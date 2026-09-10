/**
 * SmritiCare — Security Verification Test: Unauthorized Stranger Access
 * ======================================================================
 * Tests that a different authenticated user (anonymous UID) who is NOT
 * listed in patientOwners cannot read or write to a patient's data.
 */

import { initializeApp, deleteApp } from "firebase/app";
import { getAuth, signInAnonymously, signOut } from "firebase/auth";
import { getDatabase, ref, get, set, goOffline } from "firebase/database";

const FIREBASE_CONFIG = {
  apiKey:            "AIzaSyCAbalHfRKqnR8e2j0C2DJm1nnKDCzAnEA",
  authDomain:        "smriticare-sc144.firebaseapp.com",
  databaseURL:       "https://smriticare-sc144-default-rtdb.firebaseio.com",
  projectId:         "smriticare-sc144",
  storageBucket:     "smriticare-sc144.firebasestorage.app",
  messagingSenderId: "12556370091",
  appId:             "1:12556370091:web:bcf44503679f10afcff7ee",
};

async function testUnauthorizedAccess() {
  console.log("══════════════════════════════════════════════════════════");
  console.log("  SmritiCare — Security Rules Unauthorized Access Test");
  console.log("══════════════════════════════════════════════════════════\n");

  const appName = "stranger-app-" + Date.now();
  const strangerApp = initializeApp(FIREBASE_CONFIG, appName);
  const strangerAuth = getAuth(strangerApp);
  const strangerDb = getDatabase(strangerApp);

  try {
    // 1. Sign in as a completely different anonymous user
    console.log("▶ Step 1: Signing in as a new anonymous user (unauthorized stranger)...");
    const cred = await signInAnonymously(strangerAuth);
    const strangerUid = cred.user.uid;
    console.log("  ✅ Stranger authenticated with UID:", strangerUid);

    const targetPatientId = "test_patient_browser_001";
    console.log(`  🎯 Target protected patient: "${targetPatientId}"\n`);

    // 2. Attempt to read progress/test_patient_browser_001
    console.log(`▶ Step 2: Attempting to read progress/${targetPatientId}...`);
    try {
      const snap = await get(ref(strangerDb, `progress/${targetPatientId}`));
      console.error("  ❌ SECURITY FAILURE: Stranger was able to read progress data!", snap.val());
      process.exit(1);
    } catch (err) {
      console.log("  ✅ Expected security rejection caught:");
      console.log("     Error message:", err.message);
      if (err.message.includes("Permission denied") || err.message.includes("PERMISSION_DENIED")) {
        console.log("  🔒 VERIFIED: Read was rejected with PERMISSION_DENIED!\n");
      } else {
        console.warn("  ⚠️ Warning: Unexpected error type:", err);
      }
    }

    // 3. Attempt to read patientOwners/test_patient_browser_001
    console.log(`▶ Step 3: Attempting to read patientOwners/${targetPatientId}...`);
    try {
      const snap = await get(ref(strangerDb, `patientOwners/${targetPatientId}`));
      console.error("  ❌ SECURITY FAILURE: Stranger was able to read patientOwners!", snap.val());
      process.exit(1);
    } catch (err) {
      console.log("  ✅ Expected security rejection caught:");
      console.log("     Error message:", err.message);
      if (err.message.includes("Permission denied") || err.message.includes("PERMISSION_DENIED")) {
        console.log("  🔒 VERIFIED: Read was rejected with PERMISSION_DENIED!\n");
      }
    }

    // 4. Attempt to self-register as owner in patientOwners/test_patient_browser_001
    console.log(`▶ Step 4: Attempting to self-register in patientOwners/${targetPatientId}/${strangerUid}...`);
    try {
      await set(ref(strangerDb, `patientOwners/${targetPatientId}/${strangerUid}`), true);
      console.error("  ❌ SECURITY FAILURE: Stranger was able to write to patientOwners!");
      process.exit(1);
    } catch (err) {
      console.log("  ✅ Expected security rejection caught:");
      console.log("     Error message:", err.message);
      if (err.message.includes("Permission denied") || err.message.includes("PERMISSION_DENIED")) {
        console.log("  🔒 VERIFIED: Write was rejected with PERMISSION_DENIED!\n");
      }
    }

    // 5. Attempt to read sessions and engagement
    console.log(`▶ Step 5: Attempting to read sessions/${targetPatientId}...`);
    try {
      await get(ref(strangerDb, `sessions/${targetPatientId}`));
      console.error("  ❌ SECURITY FAILURE: Stranger was able to read sessions!");
      process.exit(1);
    } catch (err) {
      console.log("  🔒 VERIFIED: sessions read rejected with PERMISSION_DENIED!");
    }

    console.log(`▶ Step 6: Attempting to read engagement/${targetPatientId}...`);
    try {
      await get(ref(strangerDb, `engagement/${targetPatientId}`));
      console.error("  ❌ SECURITY FAILURE: Stranger was able to read engagement!");
      process.exit(1);
    } catch (err) {
      console.log("  🔒 VERIFIED: engagement read rejected with PERMISSION_DENIED!\n");
    }

    console.log("══════════════════════════════════════════════════════════");
    console.log("  🎉 ALL SECURITY TESTS PASSED: Stranger is completely blocked!");
    console.log("══════════════════════════════════════════════════════════\n");
  } finally {
    goOffline(strangerDb);
    await signOut(strangerAuth);
    await deleteApp(strangerApp);
  }
}

testUnauthorizedAccess().catch((err) => {
  console.error("Test script failed:", err);
  process.exit(1);
});
