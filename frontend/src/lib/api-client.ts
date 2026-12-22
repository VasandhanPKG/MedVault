import { supabase } from './supabase';

/** Every backend route lives under /api, so accept the server address with or without it. */
export const normalizeApiBaseUrl = (url: string): string => {
  const trimmed = url.trim().replace(/\/+$/, '');
  return /\/api$/i.test(trimmed) ? trimmed : `${trimmed}/api`;
};

const API_BASE_URL = normalizeApiBaseUrl(
  import.meta.env.VITE_API_URL ||
    import.meta.env.VITE_API_BASE_URL ||
    'http://localhost:5000/api'
);

export const getAuthToken = (): string | null => {
  return localStorage.getItem('medvault_token');
};

export const setAuthToken = (token: string): void => {
  localStorage.setItem('medvault_token', token);
};

export const removeAuthToken = (): void => {
  localStorage.removeItem('medvault_token');
  localStorage.removeItem('medvault_user');
};

export const getStoredUser = (): any | null => {
  const userStr = localStorage.getItem('medvault_user');
  if (userStr) {
    try {
      return JSON.parse(userStr);
    } catch {
      return null;
    }
  }
  return null;
};

export const setStoredUser = (user: any): void => {
  localStorage.setItem('medvault_user', JSON.stringify(user));
};

/** Thrown when the backend cannot be reached at all (server down, wrong URL, offline). */
export class NetworkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NetworkError';
  }
}

export const apiFetch = async (endpoint: string, options: RequestInit = {}) => {
  const token = getAuthToken();
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string> || {}),
  };

  // Only set application/json if body is not FormData
  if (!(options.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${endpoint}`, {
      ...options,
      headers,
    });
  } catch {
    throw new NetworkError(
      `Cannot reach the MedVault server at ${API_BASE_URL}. Make sure the backend is running (cd backend && npm run dev).`
    );
  }

  if (!response.ok) {
    const errorData = await response.json().catch(() => null);
    throw new Error(errorData?.error || `Server responded with HTTP ${response.status} for ${endpoint}`);
  }

  return response.json();
};

export const isProfileComplete = (user: any): boolean => {
  if (!user) return false;
  if (user.isProfileComplete === true) return true;
  const hasName = Boolean(user.name && user.name.trim().length > 0 && user.name !== "Patient");
  const hasDob = Boolean(user.dob && user.dob.trim().length > 0);
  const hasGender = Boolean(user.gender && user.gender !== "Unspecified");
  const hasBloodGroup = Boolean(user.bloodGroup && user.bloodGroup !== "Not set" && user.bloodGroup.trim().length > 0);
  const hasPhone = Boolean(user.phone && user.phone.trim().length > 5 && !user.phone.includes("00000 00000"));
  const hasEmergency = Boolean(
    user.emergencyContact &&
    user.emergencyContact.name &&
    user.emergencyContact.phone &&
    !user.emergencyContact.phone.includes("00000 00000")
  );

  return Boolean(hasName && hasDob && hasGender && hasBloodGroup && hasPhone && hasEmergency);
};

export const api = {
  login: async (credentialsOrEmail: any, maybePassword?: string) => {
    const credentials =
      typeof credentialsOrEmail === 'string'
        ? { email: credentialsOrEmail, password: maybePassword }
        : credentialsOrEmail;

    if (supabase) {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: credentials.email,
        password: credentials.password,
      });
      if (!error && data.session) {
        setAuthToken(data.session.access_token);
        const user = {
          id: data.user?.id,
          email: data.user?.email,
          name: data.user?.user_metadata?.name || 'Patient'
        };
        setStoredUser(user);
        return { token: data.session.access_token, user };
      }
    }
    const res = await apiFetch('/auth/login', { method: 'POST', body: JSON.stringify(credentials) });
    if (res.token) {
      setAuthToken(res.token);
      if (res.user) setStoredUser(res.user);
    }
    return res;
  },

  register: async (userData: any) => {
    if (supabase) {
      const { data, error } = await supabase.auth.signUp({
        email: userData.email,
        password: userData.password,
        options: {
          data: {
            name: userData.name,
            dob: userData.dob,
            gender: userData.gender,
            bloodGroup: userData.bloodGroup,
            phone: userData.phone
          }
        }
      });
      if (!error && data.session) {
        setAuthToken(data.session.access_token);
        const user = {
          id: data.user?.id,
          email: data.user?.email,
          name: userData.name
        };
        setStoredUser(user);
        return { token: data.session.access_token, user };
      }
    }
    const res = await apiFetch('/auth/register', { method: 'POST', body: JSON.stringify(userData) });
    if (res.token) {
      setAuthToken(res.token);
      if (res.user) setStoredUser(res.user);
    }
    return res;
  },

  logout: async () => {
    if (supabase) {
      await supabase.auth.signOut().catch(() => {});
    }
    removeAuthToken();
    window.location.href = '/login';
  },

  signInWithGoogle: async () => {
    if (!supabase) {
      throw new Error('Supabase client is not configured for OAuth');
    }
    // signInWithOAuth only builds a redirect URL, so confirm first that the Supabase
    // project is reachable and has the Google provider enabled.
    const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
    const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
    let settings: any;
    try {
      const response = await fetch(`${supabaseUrl}/auth/v1/settings`, {
        headers: { apikey: supabaseKey },
        signal: AbortSignal.timeout(6000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      settings = await response.json();
    } catch {
      throw new Error('Supabase authentication server is unreachable');
    }
    if (!settings?.external?.google) {
      throw new Error('Google sign-in is not enabled in the Supabase project');
    }
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}/dashboard`,
      },
    });
    if (error) throw error;
    return data;
  },

  getProfile: () => apiFetch('/auth/me'),
  changePassword: (currentPassword: string, newPassword: string) =>
    apiFetch('/auth/password', { method: 'PUT', body: JSON.stringify({ currentPassword, newPassword }) }),
  updateProfile: async (data: any) => {
    try {
      return await apiFetch('/patient/profile', { method: 'PUT', body: JSON.stringify(data) });
    } catch {
      return await apiFetch('/auth/profile', { method: 'PUT', body: JSON.stringify(data) });
    }
  },

  getRecords: () => apiFetch('/records'),
  getRecordById: (id: string) => apiFetch(`/records/${id}`),
  uploadRecord: (formData: FormData) => apiFetch('/records', { method: 'POST', body: formData }),
  deleteRecord: (id: string) => apiFetch(`/records/${id}`, { method: 'DELETE' }),

  getConditions: () => apiFetch('/conditions'),
  addCondition: (data: any) => apiFetch('/conditions', { method: 'POST', body: JSON.stringify(data) }),
  createCondition: (data: any) => apiFetch('/conditions', { method: 'POST', body: JSON.stringify(data) }),
  updateCondition: (id: string, data: any) => apiFetch(`/conditions/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteCondition: (id: string) => apiFetch(`/conditions/${id}`, { method: 'DELETE' }),

  getVaccinations: () => apiFetch('/vaccinations'),
  addVaccination: (data: any) => apiFetch('/vaccinations', { method: 'POST', body: JSON.stringify(data) }),
  createVaccination: (data: any) => apiFetch('/vaccinations', { method: 'POST', body: JSON.stringify(data) }),
  deleteVaccination: (id: string) => apiFetch(`/vaccinations/${id}`, { method: 'DELETE' }),

  getVitals: () => apiFetch('/analytics/vitals'),
  addVital: (data: any) => apiFetch('/analytics/vitals', { method: 'POST', body: JSON.stringify(data) }),

  getRiskAnalysis: () => apiFetch('/ai/risk-analysis'),

  generateEmergencyQR: (type = 'emergency', durationHours = 24) =>
    apiFetch('/emergency/generate', { method: 'POST', body: JSON.stringify({ type, durationHours }) }),
  verifyEmergencyToken: (token: string) => apiFetch(`/emergency/verify/${token}`),
  listActiveTokens: () => apiFetch('/emergency/tokens'),
  revokeToken: (token: string) => apiFetch(`/emergency/revoke/${token}`, { method: 'DELETE' }),

  askAssistant: (dataOrMessage: any) => {
    const payload = typeof dataOrMessage === 'string'
      ? { question: dataOrMessage, message: dataOrMessage }
      : { question: dataOrMessage.question || dataOrMessage.message, message: dataOrMessage.message || dataOrMessage.question, ...dataOrMessage };
    return apiFetch('/ai/assistant', { method: 'POST', body: JSON.stringify(payload) });
  },

  // Department-Specific Adaptive AI Intake
  getIntakeDepartments: () => apiFetch('/ai/intake/departments'),
  startIntakeSession: (data: { departmentId: string; language?: string }) =>
    apiFetch('/ai/intake/session/start', { method: 'POST', body: JSON.stringify(data) }),
  submitIntakeAnswer: (sessionId: string, data: { answerText: string; inputMode?: 'voice' | 'text' | 'touch'; language?: string }) =>
    apiFetch(`/ai/intake/session/${sessionId}/answer`, { method: 'POST', body: JSON.stringify(data) }),
  getIntakeSummary: (sessionId: string) => apiFetch(`/ai/intake/session/${sessionId}/summary`),
  updateIntakeSummary: (sessionId: string, data: { summary?: any; doctorNotes?: string }) =>
    apiFetch(`/ai/intake/session/${sessionId}/summary`, { method: 'PUT', body: JSON.stringify(data) }),
  verifyIntakeSession: (sessionId: string, data: { doctorName?: string; doctorNotes?: string }) =>
    apiFetch(`/ai/intake/session/${sessionId}/verify`, { method: 'POST', body: JSON.stringify(data) }),
  getPatientIntakes: () => apiFetch('/ai/intake/patient/history'),
};
