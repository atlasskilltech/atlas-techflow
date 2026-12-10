import { currentUser } from "@/lib/auth/guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await currentUser();
    return Response.json(user); // null when not signed in
  } catch (err) {
    console.error("[auth:me]", err);
    return Response.json(null);
  }
}
