# CAMPUSPASS — STAGE 11.1: REAL ENVIRONMENT READINESS REPORT

**Auditor:** Antigravity AI Systems Integration Lead  
**Scope:** Firebase Services, Environment Tools, and Real-Device Prerequisites  
**Target User:** Beginner-friendly Step-by-Step Technical Guide  
**Date:** November 10, 2026  
**Overall Readiness:** DEMO MODE ACTIVE & FULLY FUNCTIONAL — CLOUD ENVIRONMENT PENDING SETUP  

---

## 1. EXECUTIVE SUMMARY

CampusPass is currently running smoothly in **Transparent Demo Mode** on your local machine using client-side simulated services (LocalStorage, simulated OTP, and mock GPS controls). All business logic, turnstile security consoles, face capture, and geofence mathematics are verified and functional.

To transition from this local prototype to a **Real Firebase Cloud & Physical Mobile Device Testing Environment**, certain external tools (Firebase CLI and Java) and cloud configurations (Firebase Project binding, Authentication, Firestore, and Storage) must be set up.

This report inspects every component, audits what is ready versus missing, and provides a clear, beginner-friendly step-by-step installation guide.

---

## 2. FIREBASE READINESS AUDIT

| Component | Status | Detailed Findings & Evidence |
|-----------|:------:|------------------------------|
| **1. Client Firebase Config** | **NOT CONFIGURED** | [`src/services/firebase.ts`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/services/firebase.ts) is fully implemented. However, only [`.env.example`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/.env.example) exists with placeholder strings (`your-firebase-api-key-here`). No real `.env` file exists yet. The app safely detects this and runs in Demo Mode. |
| **2. Firebase Project Link** | **NOT CONFIGURED** | [`firebase.json`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/firebase.json) exists, but there is no `.firebaserc` file linking the workspace to a registered Firebase Project ID (e.g., via `firebase use --add`). |
| **3. Authentication Providers** | **NOT CONFIGURED** | Auth code in [`AuthContext.tsx`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/context/AuthContext.tsx) supports Email/Password and Firebase Custom Claims (`ADMIN`, `SECURITY`). These providers must be enabled in the Firebase Web Console. |
| **4. Cloud Firestore** | **PASS (Code) / NOT PROVISIONED (Cloud)** | [`firestore.rules`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/firestore.rules) and [`firestore.indexes.json`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/firestore.indexes.json) are authored and secure. The cloud database must be created in the Firebase Console (in Production mode, chosen region). |
| **5. Firebase Storage** | **PASS (Code) / NOT PROVISIONED (Cloud)** | [`storage.rules`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/storage.rules) is configured for max 2MB JPEG/PNG visitor face snapshots. Storage bucket must be created in the Firebase Console. |
| **6. Cloud Functions** | **PASS (Code) / PENDING DEPLOYMENT PREP** | [`functions/src/index.ts`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/functions/src/index.ts) contains 9 production-grade functions. However, `functions/node_modules` does not exist yet (requires running `npm install` inside the `functions` directory), and deploying functions requires the Google Cloud Blaze (pay-as-you-go) plan. |
| **7. Security Rules for Emulators** | **PASS** | [`firestore.rules`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/firestore.rules) and [`storage.rules`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/storage.rules) are completely ready for local emulator testing. |
| **8. SMS OTP Provider** | **NOT CONFIGURED (Intentional)** | [`src/services/smsService.ts`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/services/smsService.ts) currently uses an internal test OTP generator (`88xxxx`) with 10-minute expiry. Commercial third-party SMS gateways (e.g., Twilio, MSG91) have not been enabled, avoiding unexpected carrier fees. |

---

## 3. TESTING TOOLS & RUNTIME AUDIT (WINDOWS)

To run the **Firebase Local Emulator Suite** (which simulates Authentication, Firestore, Storage, and Cloud Functions on your laptop for free without touching cloud servers), two tools are required:

| Tool | Status | Required Action for Windows |
|------|:------:|-----------------------------|
| **Firebase CLI (`firebase-tools`)** | **FAIL (Not Installed)** | The command `firebase` is not recognized. You need to install Firebase CLI globally using Node.js. |
| **Java Runtime (JRE / JDK 11+)** | **FAIL (Not Installed)** | The command `java` is not recognized. Firestore and Cloud Pub/Sub emulators are built in Java and require a Java Runtime to execute on Windows. |
| **Auth Emulator (Port 9099)** | **CONFIGURED** | Configured in `firebase.json`. Awaits Firebase CLI. |
| **Firestore Emulator (Port 8080)** | **CONFIGURED** | Configured in `firebase.json`. Awaits Firebase CLI and Java. |
| **Storage Emulator (Port 9199)** | **CONFIGURED** | Configured in `firebase.json`. Awaits Firebase CLI. |
| **Functions Emulator (Port 5001)** | **CONFIGURED** | Configured in `firebase.json`. Awaits `functions/node_modules` install. |
| **Emulator Web UI (Port 4000)** | **CONFIGURED** | Built-in graphical dashboard to view fake database documents in your browser. |

---

## 4. BEGINNER'S STEP-BY-STEP SETUP GUIDE (WINDOWS)

Follow these steps in order when you are ready to prepare your computer for real Firebase and mobile testing:

### Step 1: Install Firebase CLI
1. Open PowerShell on Windows.
2. Run this command:
   ```powershell
   npm install -g firebase-tools
   ```
3. Test that it installed correctly:
   ```powershell
   firebase --version
   ```
   *(You should see a version number like `13.x.x`)*.

---

### Step 2: Install Java Runtime (Needed for Firebase Emulators)
The Firestore Emulator runs a lightweight local database engine written in Java.
1. Go to Adoptium OpenJDK (a trusted, free, open-source Java provider):
   - Website: **[https://adoptium.net/](https://adoptium.net/)**
2. Download the **Temurin 17 (LTS)** or **Temurin 21 (LTS)** Windows `.msi` installer.
3. Run the downloaded installer.
4. **IMPORTANT during setup:** In the installer window, make sure to check:
   - **"Set JAVA_HOME variable"**
   - **"Add to PATH"**
5. Close and reopen PowerShell, then test:
   ```powershell
   java -version
   ```
   *(You should see `openjdk version "17.x.x"` or `"21.x.x"`)*.

---

### Step 3: Log In to Firebase
In PowerShell, run:
```powershell
firebase login
```
This will open your web browser and ask you to sign in with your Google account.

---

### Step 4: Install Cloud Functions Dependencies
Before running the Functions emulator or deploying, open PowerShell in your project folder and run:
```powershell
cd functions
npm install
cd ..
```
This downloads `firebase-admin` and `firebase-functions` so the backend code can execute.

---

### Step 5: (Free) Test the Firebase Local Emulator Suite
Once Steps 1–4 are complete, you can test everything locally without spending a cent and without creating a cloud project:
```powershell
firebase emulators:start
```
- Open your browser to **`http://localhost:4000/`**
- You will see the **Firebase Emulator Suite UI** where you can inspect Auth accounts, Firestore data, and Storage buckets in real-time right on your PC!

---

### Step 6: Connecting to a Real Firebase Cloud Project (When Ready)
When you want to deploy to real cloud servers for physical mobile phones:
1. Go to the [Firebase Console](https://console.firebase.google.com/).
2. Click **Add Project** and give it a name (e.g. `campuspass-vms`).
3. Click the Web icon (`</>`) to register a Web App.
4. Copy the configuration keys into a new file named `.env` in your project folder:
   ```env
   VITE_FIREBASE_API_KEY=AIzaSy...
   VITE_FIREBASE_AUTH_DOMAIN=campuspass-vms.firebaseapp.com
   VITE_FIREBASE_PROJECT_ID=campuspass-vms
   VITE_FIREBASE_STORAGE_BUCKET=campuspass-vms.firebasestorage.app
   VITE_FIREBASE_MESSAGING_SENDER_ID=...
   VITE_FIREBASE_APP_ID=1:...
   ```
5. In the Firebase Console sidebar:
   - **Build $\rightarrow$ Authentication:** Click "Get Started" and enable **Email/Password**.
   - **Build $\rightarrow$ Firestore Database:** Click "Create Database", choose your nearest region (e.g., `asia-south1` for India), and start in **Production mode**.
   - **Build $\rightarrow$ Storage:** Click "Get Started" to initialize the bucket.

---

## 5. SUMMARY OF CURRENT STATUS

- **Can you test CampusPass right now?**  
  **YES.** CampusPass works completely in **Demo Mode**. You can open `http://localhost:5173/`, register individual and group visitors, test face snapshots, verify phone OTPs using the simulated codes, approve entries at the security turnstile, and test GPS geofencing with the simulator tools.
- **Can you connect a real smartphone on the same Wi-Fi?**  
  **YES.** Because Vite is running with `--host 0.0.0.0`, any phone on your local Wi-Fi can open `http://192.168.0.2:5173/` in Chrome or Safari.
- **Can you run Cloud Emulators or Cloud Deployment yet?**  
  **NOT YET.** This requires installing `firebase-tools` and Java on your Windows computer as outlined in Steps 1–4 above.

---

## 6. NEXT IMMEDIATE ACTION

Whenever you are ready, follow **Step 1 (`npm install -g firebase-tools`)** and **Step 2 (install OpenJDK Java from adoptium.net)** on your computer. Let me know when that is done, or if you would like me to guide you through any specific step!

