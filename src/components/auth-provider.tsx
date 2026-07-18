import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { createClient } from "@supabase/supabase-js"; 
import type { Session, User } from "@supabase/supabase-js";
import { upsertRegisteredUser } from "@/lib/store";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || "";
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || "";

// Initialize standard native client
export const supabase = createClient(supabaseUrl, supabaseAnonKey);

export type UserRole = "visitor" | "member" | "admin";

export interface AppUser {
  id: string;
  email: string | null;
  name: string;
  avatar: string | null;
  role: UserRole;
  memberId?: string;
}

interface AuthContextValue {
  user: AppUser | null;
  session: Session | null;
  loading: boolean;
  signInWithGoogle: (role: Exclude<UserRole, "admin">) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const ADMIN_EMAILS = new Set(["njbsictclub@gmail.com"]);
const PENDING_GLOBAL_KEY = "ict-pending-role-global";
const PENDING_GLOBAL_MEMBERID_KEY = "ict-pending-memberid-global";

export function generateMemberId() {
  const suffix = Math.floor(1000 + Math.random() * 9000);
  return `NJBs12134${suffix}`;
}

export function setPendingGlobalRole(role: Exclude<UserRole, "admin">) {
  if (typeof window === "undefined") return;
  localStorage.setItem(PENDING_GLOBAL_KEY, role);
  if (role === "member") {
    localStorage.setItem(PENDING_GLOBAL_MEMBERID_KEY, generateMemberId());
  } else {
    localStorage.removeItem(PENDING_GLOBAL_MEMBERID_KEY);
  }
}

function resolveRole(user: User): { role: UserRole; memberId?: string } {
  const email = user.email?.toLowerCase() ?? "";
  if (ADMIN_EMAILS.has(email)) return { role: "admin", memberId: `NJBs12134-ADMIN` };
  if (typeof window === "undefined") return { role: "visitor" };

  const storedRole = localStorage.getItem(`ict-role-${user.id}`) as UserRole | null;
  const storedMemberId = localStorage.getItem(`ict-memberid-${user.id}`);
  if (storedRole) return { role: storedRole, memberId: storedMemberId ?? undefined };

  const pendingRole = localStorage.getItem(`ict-pending-role-${email}`) as UserRole | null;
  if (pendingRole) {
    localStorage.setItem(`ict-role-${user.id}`, pendingRole);
    let memberId: string | undefined;
    if (pendingRole === "member") {
      memberId = localStorage.getItem(`ict-pending-memberid-${email}`) ?? generateMemberId();
      localStorage.setItem(`ict-memberid-${user.id}`, memberId);
    }
    localStorage.removeItem(`ict-pending-role-${email}`);
    localStorage.removeItem(`ict-pending-memberid-${email}`);
    return { role: pendingRole, memberId };
  }

  const pendingGlobal = localStorage.getItem(PENDING_GLOBAL_KEY) as UserRole | null;
  if (pendingGlobal) {
    localStorage.setItem(`ict-role-${user.id}`, pendingGlobal);
    let memberId: string | undefined;
    if (pendingGlobal === "member") {
      memberId = localStorage.getItem(PENDING_GLOBAL_MEMBERID_KEY) ?? generateMemberId();
      localStorage.setItem(`ict-memberid-${user.id}`, memberId);
    }
    localStorage.removeItem(PENDING_GLOBAL_KEY);
    localStorage.removeItem(PENDING_GLOBAL_MEMBERID_KEY);
    return { role: pendingGlobal, memberId };
  }

  if (email.includes("admin")) return { role: "admin", memberId: `NJBs12134-ADMIN` };
  return { role: "visitor" };
}

function toAppUser(user: User): AppUser {
  const { role, memberId } = resolveRole(user);
  const meta = user.user_metadata ?? {};
  const app: AppUser = {
    id: user.id,
    email: user.email ?? null,
    name: meta.full_name ?? meta.name ?? user.email?.split("@")[0] ?? "Member",
    avatar: meta.avatar_url ?? meta.picture ?? null,
    role,
    memberId,
  };
  
  upsertRegisteredUser({
    id: app.id,
    email: app.email ?? "",
    name: app.name,
    avatar: app.avatar,
    role: app.role,
    memberId: app.memberId,
    createdAt: new Date().toISOString(),
    lastSeenAt: new Date().toISOString(),
  });
  return app;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<AppUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setUser(data.session?.user ? toAppUser(data.session.user) : null);
      setLoading(false);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s);
      setUser(s?.user ? toAppUser(s.user) : null);
      setLoading(false);
    });

    return () => sub.subscription.unsubscribe();
  }, []);

  const signInWithGoogle = async (role: Exclude<UserRole, "admin">) => {
    try {
      setPendingGlobalRole(role); 
      
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: "https://njbsictclub.vercel.app",
          queryParams: {
            access_type: "offline",
            prompt: "select_account",
          },
        },
      });
      
      if (error) throw error;
    } catch (error) {
      console.error("Error signing in with Google:", error);
      throw error;
    }
  };

  const signOut = async () => {
    await supabase.auth.signOut();
  };

  return (
    <AuthContext.Provider value={{ user, session, loading, signInWithGoogle, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
