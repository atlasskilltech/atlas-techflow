"use client";

import { useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import { useAuth } from "@/components/providers/auth";
import { useTeamTypes } from "@/components/providers/team-types";
import { homeHref } from "@/components/layout/nav";

/** Landing page after sign-in: sends each user to the right first page for their role. */
export default function StartPage() {
  const params = useParams();
  const router = useRouter();
  const { user } = useAuth();
  const config = useTeamTypes().get(String(params.workspace));

  useEffect(() => {
    if (config && user) router.replace(homeHref(config, user.role));
  }, [config, user, router]);

  return null;
}
