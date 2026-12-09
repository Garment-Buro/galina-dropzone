import Image from "next/image";

export function ProfileAvatar({ className }: { className?: string }) {
  return <Image src="/storefront/profile-avatar.webp" width={80} height={80} alt="" unoptimized className={className} />;
}
