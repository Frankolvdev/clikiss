export type SocialComment = { id: string; authorId: string; authorName: string; text: string; createdAt: number };
export type SocialPost = { id: string; caption: string; createdAt: number; kind: "photo" | "video"; moderation?:{state:'pending'|'rejected'|'processing'|'failed'|'hidden'|'restricted';reason?:string}; previewStart?:number; coverTime?:number; customCover?:Blob; posterUrl?:string; previewUrl?:string; likeCount?:number; media?: Blob; mediaUrl?: string; width?: number; height?: number; story: boolean; likedBy?: string[]; savedBy?: string[]; comments?: SocialComment[] };
export type ReviewInvitation = { id: string; recipientId: string; recipientName: string; createdAt: number;submitted?:boolean;encounterId?:string|null };
export type SocialReview = { id: string; invitationId: string; authorId: string; authorName: string; text: string; stars: number; createdAt: number; reported?: boolean; simulated?: boolean };
export type SocialRecord = { person?: {id:string;name:string;image:string;avatarVideo?:string}; profileId: string; posts: SocialPost[]; invitations: ReviewInvitation[]; reviews: SocialReview[]; refreshAfterMs?:number|null; avatar?: Blob; card?:Blob; cardUrl?:string; cover?: Blob; avatarUrl?: string; avatarVideoUrl?:string; coverUrl?: string };

import { api, send } from "./api-client";
import {requestPublicationDeclaration,type PublicationDeclaration} from './photo-face-consent';
import {ensurePublicationAccess,PublicationAccessDeferred} from './publication-access';

// Preserve the account scope across UI object spreads without adding fields to JSON requests.
const socialSession=Symbol('social-session');
let sessionGeneration=0;
function bindSocialSession(record:SocialRecord,generation=sessionGeneration){Object.defineProperty(record,socialSession,{value:generation,enumerable:true,configurable:true});return record;}
export function emptySocialRecord(profileId: string): SocialRecord { return bindSocialSession({ profileId, posts: [], invitations: [], reviews: [] }); }
export function activeStories(posts: SocialPost[], now: number) { return posts.filter((post) => post.story && now - post.createdAt < 86400000); }
export function canReview(record: SocialRecord, invitationId: string, recipientId: string) { return record.profileId !== recipientId && record.invitations.some((item) => item.id === invitationId && item.recipientId === recipientId&&!item.submitted) && !record.reviews.some((item) => item.invitationId === invitationId); }

type RemoteRecord = SocialRecord & { avatarUrl?: string; avatarVideoUrl?:string; coverUrl?: string; posts: (SocialPost & { mediaUrl?: string })[] };
const snapshots = new Map<string, SocialRecord>();
export function clearSocialCache() { sessionGeneration++;snapshots.clear();if(typeof window!=='undefined')window.dispatchEvent(new Event('clikiss-social-session-changed')); }
function requireCurrentSession(generation:number){if(generation!==sessionGeneration)throw new Error('La sesión cambió. Vuelva a abrir el perfil antes de continuar.');}
async function inCurrentSession<T>(generation:number,action:()=>Promise<T>):Promise<T>{requireCurrentSession(generation);const value=await action();requireCurrentSession(generation);return value;}
export async function readSocialRecord(profileId: string): Promise<SocialRecord> {
 const generation=sessionGeneration;
 const value = await inCurrentSession(generation,()=>api<RemoteRecord>(`social/${encodeURIComponent(profileId)}`));
 requireCurrentSession(generation);
 const record: SocialRecord = bindSocialSession(value,generation);
 snapshots.set(profileId, record); return record;
}
async function upload(file: Blob, options:SocialPost|undefined,declaration:PublicationDeclaration,generation:number) {
 const form=new FormData();form.set("file",file);form.set('declaration',JSON.stringify(declaration));if(options){form.set("previewStart",String(options.previewStart??0));form.set("coverTime",String(options.coverTime??0));if(options.customCover)form.set("cover",options.customCover);}const asset=await inCurrentSession(generation,()=>api<{id:string;status:string}>("media",{method:"POST",body:form}));
 for(let attempt=0;asset.status!=='ready'&&attempt<120;attempt++){
  if(asset.status==='failed')throw new Error('El video no se pudo procesar. Intenta con otro archivo.');
  await new Promise((resolve)=>setTimeout(resolve,2000));asset.status=(await inCurrentSession(generation,()=>api<{status:string}>(`media-status/${asset.id}`))).status;
 }
 if(asset.status!=='ready')throw new Error('El video sigue procesándose. Intenta más tarde.');return asset;
}
export async function writeSocialRecord(next: SocialRecord) {
 const generation=(next as SocialRecord&{[socialSession]?:number})[socialSession]??sessionGeneration;requireCurrentSession(generation);
 const previous=snapshots.get(next.profileId)??emptySocialRecord(next.profileId);
 const hasNewFiles=(["avatar","cover","card"] as const).some(field=>next[field]&&next[field]!==previous[field])||next.posts.some(post=>!previous.posts.some(old=>old.id===post.id));
 const hasNewReviews=next.reviews.some(review=>!previous.reviews.some(old=>old.id===review.id));
 if((hasNewFiles||hasNewReviews)&&!await inCurrentSession(generation,()=>ensurePublicationAccess()))throw new PublicationAccessDeferred();
 let declaration:PublicationDeclaration|undefined;
 if(hasNewFiles){const answer=await inCurrentSession(generation,()=>requestPublicationDeclaration());if(!answer)throw new Error('Se canceló el envío a revisión.');declaration=answer;}
 const route=`social/${encodeURIComponent(next.profileId)}`;
 for(const field of ["avatar","cover","card"] as const) if(next[field]&&next[field]!==previous[field]) {const media=await upload(next[field]!,undefined,declaration!,generation);await inCurrentSession(generation,()=>send(route,{type:"photo",field,mediaId:media.id}));}
 for(const post of next.posts) if(!previous.posts.some((item)=>item.id===post.id)) {if(!post.media)throw new Error("Archivo requerido.");const media=await upload(post.media,post,declaration!,generation);await inCurrentSession(generation,()=>send("posts",{id:post.id,mediaId:media.id,caption:post.caption,story:post.story,width:post.width,height:post.height}));}
 for(const post of previous.posts) if(!next.posts.some((item)=>item.id===post.id))await inCurrentSession(generation,()=>api(`posts/${post.id}`,{method:"DELETE"}));
 for(const invitation of next.invitations) if(!previous.invitations.some((item)=>item.id===invitation.id))await inCurrentSession(generation,()=>send(route,{type:"invite",id:invitation.id,recipientId:invitation.recipientId}));
 for(const invitation of previous.invitations) if(!next.invitations.some((item)=>item.id===invitation.id))await inCurrentSession(generation,()=>send(route,{type:"revoke",id:invitation.id}));
 for(const review of next.reviews) {const old=previous.reviews.find((item)=>item.id===review.id);if(!old)await inCurrentSession(generation,()=>send(route,{type:"review",id:review.id,invitationId:review.invitationId,text:review.text,stars:review.stars}));else if(review.reported&&!old.reported)await inCurrentSession(generation,()=>send(route,{type:"report",id:review.id}));}
 requireCurrentSession(generation);
 snapshots.set(next.profileId,bindSocialSession(next,generation));window.dispatchEvent(new Event("conecta-social-update"));
}
export async function updateSocialRecord(profileId:string, update:(record:SocialRecord)=>SocialRecord) {const generation=sessionGeneration,previous=await readSocialRecord(profileId);requireCurrentSession(generation);const next=update(previous);requireCurrentSession(generation);await writeSocialRecord(next);}
