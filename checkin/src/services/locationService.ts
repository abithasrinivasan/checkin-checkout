/**
 * LocationService for CampusPass
 * Handles browser Geolocation API, coordinate validation, Haversine geofence calculation,
 * accuracy filtering, staleness evaluation, and active watch management.
 *
 * NOTE: This implementation operates strictly within browser foreground execution.
 * It does not attempt or claim continuous background tracking.
 */

import { CAMPUS_GEOFENCE_CONFIG, CampusGeofenceConfig } from '../config/constants';
import { GeofenceStatus, GpsPermissionStatus } from '../types';

export interface LocationReading {
  latitude: number;
  longitude: number;
  accuracy: number;
  timestamp: string; // ISO 8601
  distanceMeters: number;
  geofenceStatus: GeofenceStatus;
  isStale?: boolean;
}

export type LocationResult = LocationReading;

export interface LocationServiceResponse {
  success: boolean;
  reading?: LocationReading;
  status: GpsPermissionStatus;
  error?: string;
  isSecureContext: boolean;
}

export class LocationService {
  private static activeWatchId: number | null = null;

  /**
   * Validates if latitude and longitude are valid numeric geographic coordinates.
   */
  public static isValidCoordinate(latitude: unknown, longitude: unknown): boolean {
    if (typeof latitude !== 'number' || typeof longitude !== 'number') return false;
    if (isNaN(latitude) || isNaN(longitude)) return false;
    if (!isFinite(latitude) || !isFinite(longitude)) return false;
    if (latitude < -90 || latitude > 90) return false;
    if (longitude < -180 || longitude > 180) return false;
    return true;
  }

  /**
   * Checks whether accuracy is within the configured acceptable threshold.
   */
  public static isAcceptableAccuracy(
    accuracy: number,
    maxAcceptableAccuracy: number = CAMPUS_GEOFENCE_CONFIG.maxAcceptableAccuracyMeters
  ): boolean {
    return typeof accuracy === 'number' && !isNaN(accuracy) && accuracy >= 0 && accuracy <= maxAcceptableAccuracy;
  }

  /**
   * Checks whether a location timestamp is older than the staleness threshold.
   */
  public static isLocationStale(
    timestamp?: string | number | Date | null,
    staleThresholdMs: number = CAMPUS_GEOFENCE_CONFIG.staleThresholdMs
  ): boolean {
    if (!timestamp) return true;
    const timeMs = new Date(timestamp).getTime();
    if (isNaN(timeMs)) return true;
    return Date.now() - timeMs > staleThresholdMs;
  }

  /**
   * Formats elapsed duration since timestamp into human-readable string (e.g. "20s ago", "3m ago [STALE]").
   */
  public static formatElapsedDuration(timestamp?: string | number | Date): string {
    if (!timestamp) return 'No location recorded';
    const timeMs = new Date(timestamp).getTime();
    if (isNaN(timeMs)) return 'Invalid time';
    const elapsedSeconds = Math.max(0, Math.floor((Date.now() - timeMs) / 1000));

    if (elapsedSeconds < 60) {
      return `${elapsedSeconds}s ago`;
    }
    const elapsedMinutes = Math.floor(elapsedSeconds / 60);
    const isStale = elapsedSeconds * 1000 > CAMPUS_GEOFENCE_CONFIG.staleThresholdMs;
    return `${elapsedMinutes}m ago${isStale ? ' [STALE]' : ''}`;
  }

  /**
   * Calculates great-circle distance in meters between two lat/lng coordinates (Haversine formula).
   */
  public static calculateHaversineDistance(
    lat1: number,
    lon1: number,
    lat2: number,
    lon2: number
  ): number {
    if (!this.isValidCoordinate(lat1, lon1) || !this.isValidCoordinate(lat2, lon2)) {
      return NaN;
    }

    const R = 6371e3; // Earth's mean radius in meters
    const phi1 = (lat1 * Math.PI) / 180;
    const phi2 = (lat2 * Math.PI) / 180;
    const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
    const deltaLambda = ((lon2 - lon1) * Math.PI) / 180;

    const a =
      Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
      Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    return Math.round(R * c);
  }

  /**
   * Evaluates geofence status based on distance and GPS accuracy radius.
   *
   * Logic:
   * 1. If accuracy exceeds max acceptable threshold (e.g. > 50m), status is LOCATION_UNCERTAIN.
   * 2. If distance + accuracy <= campus radius, entire uncertainty bubble is inside: INSIDE_CAMPUS.
   * 3. If distance - accuracy > campus radius, entire uncertainty bubble is outside: OUTSIDE_CAMPUS.
   * 4. Otherwise (bubble straddles perimeter boundary): LOCATION_UNCERTAIN.
   */
  public static evaluateGeofence(
    latitude: number,
    longitude: number,
    accuracy: number,
    config: CampusGeofenceConfig = CAMPUS_GEOFENCE_CONFIG
  ): {
    geofenceStatus: GeofenceStatus;
    distanceMeters: number;
    isAcceptableAccuracy: boolean;
  } {
    const distanceMeters = this.calculateHaversineDistance(
      latitude,
      longitude,
      config.latitude,
      config.longitude
    );

    const isAcceptable = this.isAcceptableAccuracy(accuracy, config.maxAcceptableAccuracyMeters);

    if (isNaN(distanceMeters)) {
      return {
        geofenceStatus: 'LOCATION_UNAVAILABLE',
        distanceMeters: 0,
        isAcceptableAccuracy: false,
      };
    }

    // If accuracy is too poor, reading is uncertain
    if (!isAcceptable) {
      return {
        geofenceStatus: 'LOCATION_UNCERTAIN',
        distanceMeters,
        isAcceptableAccuracy: false,
      };
    }

    // Full confidence circle inside perimeter
    if (distanceMeters + accuracy <= config.radiusMeters) {
      return {
        geofenceStatus: 'INSIDE_CAMPUS',
        distanceMeters,
        isAcceptableAccuracy: true,
      };
    }

    // Full confidence circle outside perimeter
    if (distanceMeters - accuracy > config.radiusMeters) {
      return {
        geofenceStatus: 'OUTSIDE_CAMPUS',
        distanceMeters,
        isAcceptableAccuracy: true,
      };
    }

    // Confidence circle crosses boundary
    return {
      geofenceStatus: 'LOCATION_UNCERTAIN',
      distanceMeters,
      isAcceptableAccuracy: true,
    };
  }

  /**
   * Prompts user for browser geolocation permission and acquires current location.
   */
  public static async requestCurrentPosition(options?: {
    enableHighAccuracy?: boolean;
    timeout?: number;
    maximumAge?: number;
  }): Promise<LocationServiceResponse> {
    const isSecure = typeof window !== 'undefined' ? window.isSecureContext : true;

    // Check secure context (HTTPS / localhost)
    if (typeof window !== 'undefined' && !window.isSecureContext) {
      return {
        success: false,
        status: 'insecure_context',
        error: 'Geolocation requires a secure context (HTTPS or localhost).',
        isSecureContext: false,
      };
    }

    // Check browser support
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      return {
        success: false,
        status: 'unsupported',
        error: 'Geolocation is not supported by your browser or device.',
        isSecureContext: isSecure,
      };
    }

    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const lat = Number(position.coords.latitude.toFixed(6));
          const lon = Number(position.coords.longitude.toFixed(6));
          const acc = Math.round(position.coords.accuracy);
          const timestamp = new Date(position.timestamp).toISOString();

          const evaluation = this.evaluateGeofence(lat, lon, acc);

          resolve({
            success: true,
            status: 'granted',
            isSecureContext: isSecure,
            reading: {
              latitude: lat,
              longitude: lon,
              accuracy: acc,
              timestamp,
              distanceMeters: evaluation.distanceMeters,
              geofenceStatus: evaluation.geofenceStatus,
            },
          });
        },
        (error) => {
          let errorMsg = 'Failed to acquire location.';
          let status: GpsPermissionStatus = 'unavailable';

          switch (error.code) {
            case error.PERMISSION_DENIED:
              errorMsg = 'Location permission was denied. Please allow location access in your browser settings to proceed.';
              status = 'denied';
              break;
            case error.POSITION_UNAVAILABLE:
              errorMsg = 'Location information is currently unavailable from your device sensors.';
              status = 'unavailable';
              break;
            case error.TIMEOUT:
              errorMsg = 'Location acquisition timed out. Please ensure GPS is enabled and retry in an open area.';
              status = 'timeout';
              break;
          }

          resolve({
            success: false,
            status,
            error: errorMsg,
            isSecureContext: isSecure,
          });
        },
        {
          enableHighAccuracy: options?.enableHighAccuracy ?? true,
          timeout: options?.timeout ?? 15000,
          maximumAge: options?.maximumAge ?? 10000,
        }
      );
    });
  }

  /**
   * Starts watching location changes in foreground.
   */
  public static startWatchingPosition(
    onSuccess: (reading: LocationReading) => void,
    onError: (error: { status: GpsPermissionStatus; message: string }) => void,
    options?: {
      enableHighAccuracy?: boolean;
      timeout?: number;
      maximumAge?: number;
    }
  ): number | null {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      onError({ status: 'unsupported', message: 'Geolocation is not supported.' });
      return null;
    }

    if (this.activeWatchId !== null) {
      navigator.geolocation.clearWatch(this.activeWatchId);
    }

    this.activeWatchId = navigator.geolocation.watchPosition(
      (position) => {
        const lat = Number(position.coords.latitude.toFixed(6));
        const lon = Number(position.coords.longitude.toFixed(6));
        const acc = Math.round(position.coords.accuracy);
        const timestamp = new Date(position.timestamp).toISOString();

        const evaluation = this.evaluateGeofence(lat, lon, acc);

        onSuccess({
          latitude: lat,
          longitude: lon,
          accuracy: acc,
          timestamp,
          distanceMeters: evaluation.distanceMeters,
          geofenceStatus: evaluation.geofenceStatus,
        });
      },
      (error) => {
        let status: GpsPermissionStatus = 'unavailable';
        if (error.code === error.PERMISSION_DENIED) status = 'denied';
        else if (error.code === error.TIMEOUT) status = 'timeout';
        onError({ status, message: error.message });
      },
      {
        enableHighAccuracy: options?.enableHighAccuracy ?? true,
        timeout: options?.timeout ?? 20000,
        maximumAge: options?.maximumAge ?? 10000,
      }
    );

    return this.activeWatchId;
  }

  /**
   * Stops active location watching and resets watcher state.
   */
  public static stopWatchingPosition(): void {
    if (this.activeWatchId !== null && typeof navigator !== 'undefined' && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(this.activeWatchId);
      this.activeWatchId = null;
    }
  }

  /**
   * Returns whether a location watcher is currently active.
   */
  public static isWatching(): boolean {
    return this.activeWatchId !== null;
  }

  /**
   * Returns the current active watch ID, if any.
   */
  public static getActiveWatchId(): number | null {
    return this.activeWatchId;
  }

  /**
   * Backward-compatible alias for getDistanceInMeters.
   */
  public static getDistanceInMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
    return this.calculateHaversineDistance(lat1, lon1, lat2, lon2);
  }
}
