import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";
import { initialsOf } from "./initials";

type PersonAvatarProps = {
  name: string;
  photoUrl?: string | null;
  size?: "default" | "sm" | "lg";
  className?: string;
};

/** Photo when there is one, otherwise the initials. */
export function PersonAvatar({
  name,
  photoUrl,
  size = "default",
  className,
}: PersonAvatarProps) {
  return (
    <Avatar size={size} className={cn(className)}>
      {photoUrl && <AvatarImage src={photoUrl} alt="" />}
      <AvatarFallback aria-hidden>{initialsOf(name)}</AvatarFallback>
    </Avatar>
  );
}
