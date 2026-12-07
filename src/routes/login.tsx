import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { supabase } from "@/supabase/client";
import { useTranslation } from "@/hooks/useTranslation";
import { GoogleOutlined, GithubOutlined } from "@ant-design/icons";
import { PRODUCT_NAME } from "@/utils/brand";

type OAuthProvider = "google" | "github";

export const Route = createFileRoute("/login")({
  validateSearch: (search): { redirect?: string; email?: string } => ({
    redirect: (search.redirect as string) || undefined,
    email: (search.email as string) || undefined,
  }),
  component: Login,
});

function Login() {
  const { redirect, email: emailParam } = Route.useSearch();
  // [crm] The email form is always shown (upstream hid it unless ?email was
  // in the URL, so logging out landed on a page with no way back in). An
  // ?email=someone@x.com link still pre-fills the field.
  const [email, setEmail] = useState(
    emailParam && emailParam.includes("@") ? emailParam : "",
  );
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");

  const { translate: t } = useTranslation();

  async function handleLogInWithOauth(provider: OAuthProvider) {
    await supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: window.location.origin + (redirect || "/"),
      },
    });
  }

  async function handleLogInWithEmail(e?: React.FormEvent) {
    if (e) e.preventDefault();

    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      setMessage(t("Invalid credentials!"));
    } else {
      setEmail("");
      setPassword("");
    }
  }

  return (
    <div className="flex flex-col gap-9 justify-center items-center bg-background text-foreground h-dvh w-screen">
      {/* [crm] Product name instead of upstream "OpenBSP". */}
      <div className="text-primary tracking-tighter font-bold text-[32px] text-center px-[16px]">
        {PRODUCT_NAME}
      </div>

      <div className="flex flex-col gap-3 w-[250px]">
        <form onSubmit={handleLogInWithEmail} className="login-form">
          <label>
            <div className="label">{t("Email")}</div>
            <input
              className="text"
              placeholder="you@example.com"
              type="email"
              autoComplete="email"
              onChange={(e) => setEmail(e.target.value)}
              value={email}
            />
          </label>

          <label>
            <div className="label">{t("Password")}</div>
            <input
              className="text"
              placeholder="******"
              type="password"
              autoComplete="current-password"
              onChange={(e) => setPassword(e.target.value)}
              value={password}
            />
          </label>

          {message && (
            <div className="self-center text-destructive text-md">
              {message}
            </div>
          )}

          <button type="submit" className="primary w-full mt-[16px]">
            {t("Log in")}
          </button>
        </form>

        <div className="border-b border-border w-full" />

        <button
          type="button"
          className="primary bg-blue-500 hover:bg-blue-400 text-white w-full border-none"
          onClick={() => handleLogInWithOauth("google")}
        >
          <GoogleOutlined /> {t("Continue with Google")}
        </button>

        <button
          type="button"
          className="primary bg-gray-900 hover:bg-gray-800 text-white w-full border-none"
          onClick={() => handleLogInWithOauth("github")}
        >
          <GithubOutlined /> {t("Continue with GitHub")}
        </button>
      </div>
    </div>
  );
}
