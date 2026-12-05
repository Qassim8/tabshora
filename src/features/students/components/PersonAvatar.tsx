import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useAttachment } from "@/hooks/queries";
import { cn } from "@/lib/utils";
import { initialsOf } from "./initials";

type PersonAvatarProps = {
  name: string;
  /** A student's photo (an attachment id); guardians have none. */
  photoAttachmentId?: string | null;
  size?: "default" | "sm" | "lg";
  className?: string;
};

/** The photo when there is one (and it loads), otherwise the initials. */
export function PersonAvatar({
  name,
  photoAttachmentId,
  size = "default",
  className,
}: PersonAvatarProps) {
  const photo = useAttachment(photoAttachmentId);
  return (
    <Avatar size={size} className={cn(className)}>
      {photo.data && <AvatarImage src={photo.data.url} alt="" />}
      <AvatarFallback aria-hidden>{initialsOf(name)}</AvatarFallback>
    </Avatar>
  );
}
