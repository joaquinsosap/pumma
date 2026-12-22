import type { Metadata } from "next";
import { AuthForm } from "@/components/auth/AuthForm";
import { nextPath } from "@/lib/auth/next-path";

export const metadata: Metadata = { title: "Sign in · P.U.M.M.A" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  return (
    <AuthForm mode="login" next={nextPath((await searchParams).next)} />
  );
}
