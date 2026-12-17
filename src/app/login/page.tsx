import { redirect } from "next/navigation";
import { LoginCard } from "@/components/LoginCard";
import { getCurrentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const user = await getCurrentUser();
  if (user) {
    redirect("/");
  }
  return <LoginCard />;
}
