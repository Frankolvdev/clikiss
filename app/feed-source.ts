import { api, send } from "./api-client";
import {ensurePublicationAccess,PublicationAccessDeferred} from './publication-access';
import type { SocialRecord, SocialPost } from "./social-store";
import type { FeedCursor, FeedFilter, FeedPage, PostCommand } from "./feed-model";
export interface FeedDataSource {
 page(filter:FeedFilter,cursor:FeedCursor|null,limit:number,profileIds:string[],signal?:AbortSignal):Promise<FeedPage>;
 stories(now:number,signal?:AbortSignal):Promise<SocialRecord[]>;
 media(postId:string):Promise<Blob|string>;
 mutate(profileId:string,postId:string,command:PostCommand):Promise<void>;
}
const mediaUrls=new Map<string,string>();
export const feedDataSource:FeedDataSource={
 async page(filter,cursor,limit,_profileIds,signal){const params=new URLSearchParams({filter,limit:String(Math.min(50,limit))});if(cursor){params.set("at",String(cursor.createdAt));params.set("id",cursor.id);if(cursor.cursorAt)params.set('cursorAt',cursor.cursorAt);}const page=await api<FeedPage>(`feed?${params}`,{signal});for(const item of page.items){const post=item.post as SocialPost&{mediaUrl:string};mediaUrls.set(post.id,post.mediaUrl);}return page;},
 async stories(_now,signal){return api<SocialRecord[]>("stories",{signal});},
 async media(id){const url=mediaUrls.get(id);if(!url)throw new Error("Archivo no disponible.");return url;},
 async mutate(_profileId,postId,command){if(command.type==='add-comment'&&!await ensurePublicationAccess())throw new PublicationAccessDeferred();await send(`posts/${postId}`,command,"PATCH");},
};
