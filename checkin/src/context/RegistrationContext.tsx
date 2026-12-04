import React, { createContext, useContext, useReducer, ReactNode } from 'react';
import { VisitorMember, GpsCoordinates } from '../types';

export interface IndividualRegistrationData {
  visitorId: string;
  fullName: string;
  phone: string;
  companyName: string;
  purpose: string;
  hostName: string;
  hostDepartment: string;
  vehicleNumber?: string;
  consentGiven: boolean;
  visitId?: string;
}

export interface GroupRegistrationData {
  groupId: string;
  organizationName: string;
  leaderName: string;
  leaderPhone: string;
  purpose: string;
  hostName: string;
  hostDepartment: string;
  expectedCount: number;
}

export interface RegistrationState {
  currentFlow: 'individual' | 'group' | null;
  currentStep: number;
  individual: IndividualRegistrationData;
  group: GroupRegistrationData;
  members: VisitorMember[];
  activeMemberId: string | null;
  isSubmitting: boolean;
  error: string | null;
}

type RegistrationAction =
  | { type: 'SET_FLOW'; payload: 'individual' | 'group' | null }
  | { type: 'SET_STEP'; payload: number }
  | { type: 'UPDATE_INDIVIDUAL'; payload: Partial<IndividualRegistrationData> }
  | { type: 'UPDATE_GROUP'; payload: Partial<GroupRegistrationData> }
  | { type: 'ADD_MEMBER'; payload: VisitorMember }
  | { type: 'REMOVE_MEMBER'; payload: string }
  | { type: 'UPDATE_MEMBER'; payload: { memberId: string; updates: Partial<VisitorMember> } }
  | { type: 'SET_ACTIVE_MEMBER'; payload: string | null }
  | { type: 'SET_SUBMITTING'; payload: boolean }
  | { type: 'SET_ERROR'; payload: string | null }
  | { type: 'RESET_REGISTRATION' };

const initialIndividual: IndividualRegistrationData = {
  visitorId: '',
  fullName: '',
  phone: '',
  companyName: '',
  purpose: '',
  hostName: '',
  hostDepartment: '',
  vehicleNumber: '',
  consentGiven: false,
};

const initialGroup: GroupRegistrationData = {
  groupId: '',
  organizationName: '',
  leaderName: '',
  leaderPhone: '',
  purpose: '',
  hostName: '',
  hostDepartment: '',
  expectedCount: 2,
};

const initialState: RegistrationState = {
  currentFlow: null,
  currentStep: 1,
  individual: initialIndividual,
  group: initialGroup,
  members: [],
  activeMemberId: null,
  isSubmitting: false,
  error: null,
};

function registrationReducer(state: RegistrationState, action: RegistrationAction): RegistrationState {
  switch (action.type) {
    case 'SET_FLOW':
      return {
        ...state,
        currentFlow: action.payload,
        currentStep: 1,
        error: null,
      };

    case 'SET_STEP':
      return {
        ...state,
        currentStep: action.payload,
      };

    case 'UPDATE_INDIVIDUAL':
      return {
        ...state,
        individual: {
          ...state.individual,
          ...action.payload,
        },
      };

    case 'UPDATE_GROUP':
      return {
        ...state,
        group: {
          ...state.group,
          ...action.payload,
        },
      };

    case 'ADD_MEMBER':
      return {
        ...state,
        members: [...state.members, action.payload],
      };

    case 'REMOVE_MEMBER':
      return {
        ...state,
        members: state.members.filter((m) => m.memberId !== action.payload),
        activeMemberId: state.activeMemberId === action.payload ? null : state.activeMemberId,
      };

    case 'UPDATE_MEMBER':
      return {
        ...state,
        members: state.members.map((m) =>
          m.memberId === action.payload.memberId ? { ...m, ...action.payload.updates } : m
        ),
      };

    case 'SET_ACTIVE_MEMBER':
      return {
        ...state,
        activeMemberId: action.payload,
      };

    case 'SET_SUBMITTING':
      return {
        ...state,
        isSubmitting: action.payload,
      };

    case 'SET_ERROR':
      return {
        ...state,
        error: action.payload,
      };

    case 'RESET_REGISTRATION':
      return initialState;

    default:
      return state;
  }
}

interface RegistrationContextType {
  state: RegistrationState;
  dispatch: React.Dispatch<RegistrationAction>;
  setFlow: (flow: 'individual' | 'group' | null) => void;
  setStep: (step: number) => void;
  updateIndividual: (data: Partial<IndividualRegistrationData>) => void;
  updateGroup: (data: Partial<GroupRegistrationData>) => void;
  addMember: (member: VisitorMember) => void;
  removeMember: (memberId: string) => void;
  updateMember: (memberId: string, updates: Partial<VisitorMember>) => void;
  setActiveMember: (memberId: string | null) => void;
  setSubmitting: (isSubmitting: boolean) => void;
  setError: (error: string | null) => void;
  resetRegistration: () => void;
}

const RegistrationContext = createContext<RegistrationContextType | undefined>(undefined);

export const RegistrationProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [state, dispatch] = useReducer(registrationReducer, initialState);

  const setFlow = (flow: 'individual' | 'group' | null) => dispatch({ type: 'SET_FLOW', payload: flow });
  const setStep = (step: number) => dispatch({ type: 'SET_STEP', payload: step });
  const updateIndividual = (data: Partial<IndividualRegistrationData>) =>
    dispatch({ type: 'UPDATE_INDIVIDUAL', payload: data });
  const updateGroup = (data: Partial<GroupRegistrationData>) =>
    dispatch({ type: 'UPDATE_GROUP', payload: data });
  const addMember = (member: VisitorMember) => dispatch({ type: 'ADD_MEMBER', payload: member });
  const removeMember = (memberId: string) => dispatch({ type: 'REMOVE_MEMBER', payload: memberId });
  const updateMember = (memberId: string, updates: Partial<VisitorMember>) =>
    dispatch({ type: 'UPDATE_MEMBER', payload: { memberId, updates } });
  const setActiveMember = (memberId: string | null) =>
    dispatch({ type: 'SET_ACTIVE_MEMBER', payload: memberId });
  const setSubmitting = (isSubmitting: boolean) =>
    dispatch({ type: 'SET_SUBMITTING', payload: isSubmitting });
  const setError = (error: string | null) => dispatch({ type: 'SET_ERROR', payload: error });
  const resetRegistration = () => dispatch({ type: 'RESET_REGISTRATION' });

  return (
    <RegistrationContext.Provider
      value={{
        state,
        dispatch,
        setFlow,
        setStep,
        updateIndividual,
        updateGroup,
        addMember,
        removeMember,
        updateMember,
        setActiveMember,
        setSubmitting,
        setError,
        resetRegistration,
      }}
    >
      {children}
    </RegistrationContext.Provider>
  );
};

export const useRegistration = (): RegistrationContextType => {
  const context = useContext(RegistrationContext);
  if (!context) {
    throw new Error('useRegistration must be used within a RegistrationProvider');
  }
  return context;
};

