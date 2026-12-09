"use client";

import FeedMedia from "./feed-media";
import type { SocialPost } from "./social-store";

export default function ProfilePostMedia({ post, alt }: { post: SocialPost; alt: string }) {
  if(post.moderation?.state==='processing'||post.moderation?.state==='failed')return <div className="profile-post-processing" role="status">{post.moderation.state==='failed'?'El archivo no se pudo procesar. Puedes eliminarlo y volver a enviarlo.':'El archivo se está procesando. La vista previa aparecerá cuando termine.'}</div>;
  return <FeedMedia post={post} suspended={false} alt={alt}/>;
}
