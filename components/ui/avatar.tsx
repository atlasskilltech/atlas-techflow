"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";

/** Initials from a name, falling back to the email's local part. */
export function initialsOf(name: string | null | undefined, email: string | null | undefined): string {
  const source = (name ?? "").trim() || (email ?? "").split("@")[0].replace(/[._-]+/g, " ").trim();
  const letters = source
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return letters || "?";
}

/**
 * Round user avatar: the Google profile photo when we have one, otherwise
 * the user's initials. Falls back to initials if the photo fails to load.
 */
export function Avatar({
  name,
  email,
  picture,
  size = 32,
  className,
}: {
  name?: string | null;
  email?: string | null;
  picture?: string | null;
  size?: number;
  className?: string;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const showImg = Boolean(picture) && failed !== picture;
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary font-semibold text-primary-foreground",
        className,
      )}
      style={{ width: size, height: size, fontSize: Math.max(10, Math.round(size * 0.38)) }}
      title={name || email || undefined}
    >
      {showImg ? (
        // Google photo URLs are external and tiny; next/image would need remotePatterns config.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={picture!}
          alt=""
          width={size}
          height={size}
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover"
          onError={() => setFailed(picture ?? null)}
        />
      ) : (
        initialsOf(name, email)
      )}
    </span>
  );
}
