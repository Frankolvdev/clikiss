/** @typedef {'discover'|'likes'|'matches'|'profile'|'wallet'|'verification'} AccountSection */
/** @typedef {'information'|'social'|'publications'|'reputation'} ProfileTab */
/** Resolve current URLs and links sent before the account views were separated.
 * @param {URL} url
 * @returns {{section:AccountSection,tab:ProfileTab}}
 */
export function accountDestination(url) {
 const params=url.searchParams,section=params.get('section'),tab=params.get('tab');
 if(section==='wallet'||section==='verification'||section==='discover'||section==='likes'||section==='matches')return {section,tab:'information'};
 if(section==='profile')return {section,tab:tab==='social'||tab==='publications'||tab==='reputation'?tab:'information'};
 if(params.get('verification')==='return')return {section:'verification',tab:'information'};
 if(params.get('wallet')==='return')return {section:'wallet',tab:'information'};
 if(params.get('reputation')==='return')return {section:'profile',tab:'reputation'};
 return {section:'discover',tab:'information'};
}
/** @param {{kind:string,link:string}} notice */
export function noticeDestination(notice) {
 if(notice.kind.startsWith('media-')||notice.kind.startsWith('text-'))return {section:/** @type {const} */('profile'),tab:/** @type {const} */('publications')};
 try {return accountDestination(new URL(notice.link,'https://clikiss.invalid'));}
 catch {return {section:/** @type {const} */('profile'),tab:/** @type {const} */('information')};}
}
/** @param {AccountSection} section @param {ProfileTab} [tab] */
export function accountHref(section,tab='information') {
 const params=new URLSearchParams({section});
 if(section==='profile'&&tab!=='information')params.set('tab',tab);
 return '/?'+params;
}
