import type { NextAuthOptions } from "next-auth";
import GoogleProvider from "next-auth/providers/google";
import GitHubProvider from "next-auth/providers/github";

function getAllowedEmails(): string[] {
  const raw = process.env.ADMIN_EMAIL || "";
  return raw
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

export const authOptions: NextAuthOptions = {
  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
    }),
    GitHubProvider({
      clientId: process.env.GITHUB_ID!,
      clientSecret: process.env.GITHUB_SECRET!,
      // Required for GitHub RFC 9207 `iss` callback parameter with openid-client v5
      issuer: "https://github.com/login/oauth",
    }),
  ],
  pages: {
    signIn: "/auth/signin",
    error: "/auth/error",
  },
  callbacks: {
    async signIn({ user }) {
      const allowedEmails = getAllowedEmails();
      // Fail closed: require ADMIN_EMAIL to be configured
      if (allowedEmails.length === 0) {
        console.error("ADMIN_EMAIL is not configured; denying sign-in.");
        return false;
      }
      const userEmail = (user.email || "").trim().toLowerCase();
      const allowed = Boolean(userEmail) && allowedEmails.includes(userEmail);
      if (!allowed) {
        console.warn(`Sign-in denied for email "${userEmail || "(none)"}"; not in ADMIN_EMAIL allowlist.`);
      }
      return allowed;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.sub;
      }
      return session;
    },
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
      }
      return token;
    },
  },
  session: {
    strategy: "jwt",
    maxAge: 30 * 24 * 60 * 60, // 30 days
  },
  secret: process.env.NEXTAUTH_SECRET,
};

declare module "next-auth" {
  interface Session {
    user: {
      id?: string;
      name?: string | null;
      email?: string | null;
      image?: string | null;
    };
  }
}
