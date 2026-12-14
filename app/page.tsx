import { redirect } from "next/navigation";
import { defaultTypeId } from "@/lib/db/team-types";

export const dynamic = "force-dynamic";

export default async function Home() {
  redirect(`/${await defaultTypeId()}/dashboard`);
}
