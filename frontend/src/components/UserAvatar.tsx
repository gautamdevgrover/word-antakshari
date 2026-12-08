"use client";

export const AVATAR_COLORS = ["emerald", "sky", "violet", "amber", "rose"] as const;

export const AVATAR_COLOR_STYLES: Record<string, string> = {
  emerald: "bg-gradient-to-br from-[#2EE59D] to-emerald-600 text-[#04140D]",
  sky: "bg-gradient-to-br from-cyan-400 to-sky-600 text-[#04141D]",
  violet: "bg-gradient-to-br from-violet-400 to-purple-600 text-white",
  amber: "bg-gradient-to-br from-amber-300 to-orange-500 text-[#1B1002]",
  rose: "bg-gradient-to-br from-rose-400 to-pink-600 text-white",
};

export const AVATAR_EMOJIS = [
  "🦊", "🐼", "🦁", "🐯", "🐸", "🐙", "🦉", "🦄",
  "🐉", "🤖", "⚡", "🔥", "👑", "🎯", "🧠", "💎",
] as const;

interface UserAvatarProps {
  name: string;
  avatarColor?: string | null;
  avatarEmoji?: string | null;
  avatarImage?: string | null;
  size?: "xs" | "sm" | "md" | "lg";
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<UserAvatarProps["size"]>, string> = {
  xs: "h-7 w-7 text-xs",
  sm: "h-9 w-9 text-sm",
  md: "h-11 w-11 text-base",
  lg: "h-14 w-14 text-2xl",
};

const EMOJI_CLASSES: Record<NonNullable<UserAvatarProps["size"]>, string> = {
  xs: "text-sm",
  sm: "text-lg",
  md: "text-xl",
  lg: "text-3xl",
};

export function UserAvatar({
  name,
  avatarColor = "emerald",
  avatarEmoji,
  avatarImage,
  size = "sm",
  className = "",
}: UserAvatarProps) {
  const colorStyle =
    AVATAR_COLOR_STYLES[avatarColor || "emerald"] || AVATAR_COLOR_STYLES.emerald;
  const sizeClass = SIZE_CLASSES[size];

  if (avatarImage) {
    return (
      <span
        className={`relative inline-flex shrink-0 overflow-hidden rounded-full border border-white/15 bg-black/40 ${sizeClass} ${className}`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={avatarImage}
          alt={name}
          className="h-full w-full object-cover"
        />
      </span>
    );
  }

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-bold shadow-xs ${colorStyle} ${sizeClass} ${className}`}
    >
      {avatarEmoji ? (
        <span className={EMOJI_CLASSES[size]} aria-hidden="true">
          {avatarEmoji}
        </span>
      ) : (
        (name.trim()[0] || "?").toUpperCase()
      )}
    </span>
  );
}

/**
 * Center-crops an uploaded image file to 160x160 and compresses it under ~80KB.
 */
export async function compressAvatarFile(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Please select an image file (JPG, PNG, or WebP).");
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error("Image is too large (max 10MB).");
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not read this image."));
      el.src = objectUrl;
    });

    const size = 160;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Image processing is unavailable in this browser.");
    }

    const srcSide = Math.min(img.width, img.height);
    const sx = Math.max(0, (img.width - srcSide) / 2);
    const sy = Math.max(0, (img.height - srcSide) / 2);
    ctx.drawImage(img, sx, sy, srcSide, srcSide, 0, 0, size, size);

    // Prefer compact WebP; fallback to JPEG if browser lacks WebP encoding
    let dataUrl = canvas.toDataURL("image/webp", 0.82);
    if (!dataUrl.startsWith("data:image/webp")) {
      dataUrl = canvas.toDataURL("image/jpeg", 0.82);
    }
    if (dataUrl.length > 135_000) {
      dataUrl = canvas.toDataURL("image/jpeg", 0.65);
    }
    if (dataUrl.length > 135_000) {
      throw new Error("Compressed photo is still too big. Please pick another image.");
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
