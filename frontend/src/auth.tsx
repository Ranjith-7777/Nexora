import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import {
  api,
  ApiError,
  endSession,
  errorMessage,
  type Role,
  type User,
} from "./api";

type Auth = {
  user: User | null;
  loading: boolean;
  sessionError: string;
  updateUser: (user: User) => void;
  reload: () => Promise<User | null>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<Auth | null>(null);

async function fetchUser() {
  try {
    const { user, renewable } = await api<{
      user: User | null;
      renewable: boolean;
    }>("/auth/session");
    // Asking for the user renews the session first.
    return renewable ? await api<User>("/auth/me") : user;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionError, setSessionError] = useState("");

  useEffect(() => {
    let active = true;
    const clear = () => setUser(null);
    window.addEventListener("nexora:session-expired", clear);
    void fetchUser()
      .then((value) => {
        if (active) setUser(value);
      })
      .catch((error: unknown) => {
        if (active) setSessionError(errorMessage(error));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      window.removeEventListener("nexora:session-expired", clear);
    };
  }, []);

  async function reload() {
    try {
      const value = await fetchUser();
      setUser(value);
      setSessionError("");
      return value;
    } catch (error) {
      setSessionError(errorMessage(error));
      throw error;
    }
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        sessionError,
        updateUser: (value) => {
          setUser(value);
          setSessionError("");
        },
        reload,
        signOut: async () => {
          await endSession();
          setUser(null);
        },
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("AuthProvider is required");
  return value;
}

export function Protected({ roles }: { roles?: Role[] }) {
  const auth = useAuth();
  const location = useLocation();
  if (auth.loading)
    return (
      <p className="py-12" role="status">
        Checking your session…
      </p>
    );
  if (auth.sessionError && !auth.user) {
    return (
      <div className="py-12">
        <p role="alert">{auth.sessionError}</p>
        <button
          className="action mt-4"
          onClick={() => void auth.reload().catch(() => undefined)}
        >
          Retry
        </button>
      </div>
    );
  }
  if (!auth.user)
    return (
      <Navigate
        to="/login"
        state={{ from: location.pathname + location.search }}
        replace
      />
    );
  if (roles && !roles.includes(auth.user.role_name))
    return <Navigate to="/unauthorized" replace />;
  return <Outlet />;
}
