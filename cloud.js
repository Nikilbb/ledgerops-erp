/**
 * Shared Live Cloud Layer (Frankfurter FX + Firebase Auth + Firestore Sync + Functions Relay)
 * - Live FX works immediately out-of-the-box with ZERO API keys.
 * - Firebase Auth (Email/Password + Google Sign-In), RBAC (admin / sales_rep / warehouse),
 *   and real-time Firestore sync activate automatically once Firebase Web Config is saved
 *   in the in-app Cloud Settings modal (or embedded in window.NIKIL_FIREBASE_CONFIG).
 */

const CONFIG_KEY = "nikil_suite_cloud_config_v1";
const FX_CACHE_KEY = "nikil_suite_fx_cache_v1";

export const DEFAULT_FX = {
  EUR: { symbol: "€", rate: 1 },
  USD: { symbol: "$", rate: 1.08 },
  GBP: { symbol: "£", rate: 0.85 },
  INR: { symbol: "₹", rate: 90.5 },
};

export async function fetchLiveFxRates() {
  try {
    const resp = await fetch("https://open.er-api.com/v6/latest/EUR", {
      signal: AbortSignal.timeout(5000),
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const json = await resp.json();
    const rates = {
      EUR: { symbol: "€", rate: 1 },
      USD: { symbol: "$", rate: Number(json.rates.USD) || DEFAULT_FX.USD.rate },
      GBP: { symbol: "£", rate: Number(json.rates.GBP) || DEFAULT_FX.GBP.rate },
      INR: { symbol: "₹", rate: Number(json.rates.INR) || DEFAULT_FX.INR.rate },
    };
    const date = json.time_last_update_utc ? new Date(json.time_last_update_utc).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10);
    const payload = { rates, date, source: "LIVE" };
    localStorage.setItem(FX_CACHE_KEY, JSON.stringify(payload));
    return payload;
  } catch {
    try {
      const cached = JSON.parse(localStorage.getItem(FX_CACHE_KEY) || "null");
      if (cached?.rates) return { ...cached, source: "CACHED" };
    } catch {}
    return { rates: DEFAULT_FX, date: "demo", source: "DEFAULT" };
  }
}

export const DEFAULT_FIREBASE_CONFIG = {
  projectId: "nikil-suite-crm-erp",
  appId: "1:376056952346:web:1dbc318d875124674883a3",
  storageBucket: "nikil-suite-crm-erp.firebasestorage.app",
  apiKey: "AIzaSyD5ue2TOUEpzVzVWsvyirFsnl_bypR30mk",
  authDomain: "nikil-suite-crm-erp.firebaseapp.com",
  messagingSenderId: "376056952346",
};

export function loadCloudConfig() {
  if (window.NIKIL_FIREBASE_CONFIG?.projectId) {
    return {
      firebaseConfig: window.NIKIL_FIREBASE_CONFIG,
      workspaceId: window.NIKIL_WORKSPACE_ID || "default",
      functionsBaseUrl: window.NIKIL_FUNCTIONS_URL || "",
      stripePaymentLink: window.NIKIL_STRIPE_LINK || "",
    };
  }
  try {
    const saved = JSON.parse(localStorage.getItem(CONFIG_KEY) || "null");
    if (saved) {
      return {
        ...saved,
        firebaseConfig: saved.firebaseConfig === "demo" ? null : saved.firebaseConfig || DEFAULT_FIREBASE_CONFIG,
      };
    }
  } catch {}
  return {
    firebaseConfig: DEFAULT_FIREBASE_CONFIG,
    workspaceId: "default",
    functionsBaseUrl: "",
    stripePaymentLink: "",
  };
}

export function saveCloudConfig(cfg) {
  localStorage.setItem(CONFIG_KEY, JSON.stringify(cfg));
}

export const ROLE_PERMS = {
  admin: {
    label: "Admin",
    canEditDeals: true,
    canDelete: true,
    canManageInventory: true,
    canManagePOs: true,
    canCreateSO: true,
    canFulfillSO: true,
    canConfigure: true,
  },
  sales_rep: {
    label: "Sales Rep",
    canEditDeals: true,
    canDelete: false,
    canManageInventory: false,
    canManagePOs: false,
    canCreateSO: true,
    canFulfillSO: false,
    canConfigure: false,
  },
  warehouse: {
    label: "Warehouse",
    canEditDeals: false,
    canDelete: false,
    canManageInventory: true,
    canManagePOs: true,
    canCreateSO: false,
    canFulfillSO: true,
    canConfigure: false,
  },
};

let fb = null; // lazy-loaded Firebase SDK instances

export async function initFirebaseIfConfigured() {
  const cfg = loadCloudConfig();
  if (!cfg.firebaseConfig?.apiKey || !cfg.firebaseConfig?.projectId) {
    return { connected: false, reason: "missing_config" };
  }
  if (fb) return { connected: true, ...fb, cfg };

  const [appMod, authMod, fsMod] = await Promise.all([
    import("https://www.gstatic.com/firebasejs/11.1.0/firebase-app.js"),
    import("https://www.gstatic.com/firebasejs/11.1.0/firebase-auth.js"),
    import("https://www.gstatic.com/firebasejs/11.1.0/firebase-firestore.js"),
  ]);

  const app = appMod.getApps().length ? appMod.getApp() : appMod.initializeApp(cfg.firebaseConfig);
  const auth = authMod.getAuth(app);
  const db = fsMod.getFirestore(app);
  fb = { app, auth, db, authMod, fsMod };
  return { connected: true, ...fb, cfg };
}

export async function callCloudFunction(endpointName, body) {
  const cfg = loadCloudConfig();
  if (!cfg.functionsBaseUrl) {
    return { ok: false, skipped: true, reason: "No Cloud Functions URL configured" };
  }
  let token = "";
  if (fb?.auth?.currentUser) {
    token = await fb.auth.currentUser.getIdToken();
  }
  const url = `${cfg.functionsBaseUrl.replace(/\/$/, "")}/${endpointName}`;
  const resp = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const data = await resp.json().catch(() => ({}));
  return resp.ok ? { ok: true, ...data } : { ok: false, error: data.error || `HTTP ${resp.status}` };
}

export async function ensureWorkspaceMember(user, desiredRole = "admin") {
  if (!fb || !user) return "admin";
  const { workspaceId } = loadCloudConfig();
  const { doc, getDoc, setDoc, writeBatch, serverTimestamp } = fb.fsMod;
  const wsRef = doc(fb.db, "workspaces", workspaceId);
  const memRef = doc(fb.db, "workspaces", workspaceId, "members", user.uid);
  try {
    const memSnap = await getDoc(memRef);
    if (memSnap.exists()) return memSnap.data().role || "warehouse";
  } catch {
    // Member doc not created yet or first-time workspace bootstrap
  }
  try {
    const batch = writeBatch(fb.db);
    batch.set(wsRef, {
      name: "My Workspace",
      ownerUid: user.uid,
      createdAt: serverTimestamp(),
    });
    batch.set(memRef, {
      role: "admin",
      email: user.email || "",
      displayName: user.displayName || user.email?.split("@")[0] || "Admin",
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return "admin";
  } catch {
    await setDoc(memRef, {
      role: desiredRole,
      email: user.email || "",
      displayName: user.displayName || user.email?.split("@")[0] || "Member",
      createdAt: serverTimestamp(),
    });
    return desiredRole;
  }
}
