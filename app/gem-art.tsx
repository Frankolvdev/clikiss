'use client';
import {useId,type CSSProperties} from 'react';
import type {Gem} from '../shared/gems';
import './gem-art.css';

const stones:Record<Gem,{outline:string;facets:string[];light:string;mid:string;dark:string;delay:string}>={
 quartz:{outline:'M40 5 59 19 62 56 41 73 20 57 22 20Z',facets:['M40 5 35 26 22 20Z','M40 5 59 19 47 27 35 26Z','M22 20 35 26 33 55 20 57Z','M35 26 47 27 48 56 33 55Z','M47 27 59 19 62 56 48 56Z','M20 57 33 55 41 73Z','M33 55 48 56 41 73Z'],light:'#fff2ff',mid:'#d398e2',dark:'#66336e',delay:'-1s'},
 ruby:{outline:'M25 9 56 9 71 25 71 54 55 70 25 70 9 54 9 25Z',facets:['M25 9 30 24 9 25Z','M25 9 56 9 50 24 30 24Z','M56 9 71 25 50 24Z','M71 25 71 54 55 48 55 30 50 24Z','M71 54 55 70 49 55 55 48Z','M55 70 25 70 30 55 49 55Z','M25 70 9 54 25 48 30 55Z','M9 54 9 25 25 30 25 48Z','M30 24 50 24 55 30 55 48 49 55 30 55 25 48 25 30Z'],light:'#ffc4d6',mid:'#f21b57',dark:'#640c31',delay:'-2.4s'},
 emerald:{outline:'M24 7 57 7 68 18 68 60 56 73 24 73 12 60 12 19Z',facets:['M24 7 57 7 51 20 30 20Z','M57 7 68 18 54 26 51 20Z','M68 18 68 60 54 53 54 26Z','M68 60 56 73 50 59 54 53Z','M56 73 24 73 30 59 50 59Z','M24 73 12 60 26 53 30 59Z','M12 60 12 19 26 26 26 53Z','M12 19 24 7 30 20 26 26Z','M30 20 51 20 54 26 54 53 50 59 30 59 26 53 26 26Z'],light:'#b7ffe2',mid:'#1ba879',dark:'#063f3b',delay:'-3.7s'},
 'tiger-eye':{outline:'M40 6C58 6 69 21 69 40S57 73 40 73 11 58 11 40 22 6 40 6Z',facets:['M14 27Q39 13 63 14L68 26Q38 22 12 42Z','M12 44Q39 28 69 29L69 40Q40 41 16 59Z','M18 62Q40 46 67 47L62 62Q41 60 28 70Z'],light:'#ffe4a1',mid:'#c58b2f',dark:'#57300f',delay:'-4.6s'},
 brilliant:{outline:'M40 5 58 10 71 23 76 40 71 57 58 70 40 75 22 70 9 57 4 40 9 23 22 10Z',facets:['M40 5 40 25 22 10Z','M40 5 58 10 53 28 40 25Z','M58 10 71 23 53 28Z','M71 23 76 40 55 40 53 28Z','M76 40 71 57 53 53 55 40Z','M71 57 58 70 53 53Z','M58 70 40 75 40 56 53 53Z','M40 75 22 70 27 53 40 56Z','M22 70 9 57 27 53Z','M9 57 4 40 24 40 27 53Z','M4 40 9 23 27 28 24 40Z','M9 23 22 10 27 28Z','M27 28 40 25 53 28 55 40 53 53 40 56 27 53 24 40Z'],light:'#f3edff',mid:'#9694ed',dark:'#3b397c',delay:'-5.8s'},
 diamond:{outline:'M22 12 58 12 75 31 40 73 5 31Z',facets:['M22 12 28 31 5 31Z','M22 12 40 12 28 31Z','M40 12 58 12 52 31 28 31Z','M58 12 75 31 52 31Z','M5 31 28 31 40 73Z','M28 31 52 31 40 73Z','M52 31 75 31 40 73Z'],light:'#efffff',mid:'#82d4ed',dark:'#225a8e',delay:'-2.9s'},
};

/** Vector artwork: no image downloads, JavaScript animation loops or layout shifts. */
export default function GemArt({gem='diamond',size='large'}:{gem?:Gem;size?:'small'|'large'|'hero'}){
 const id=useId().replace(/:/g,''),stone=stones[gem];
 return <span className={`gem-art gem-art--${size} gem-art--${gem}`} style={{'--stone-color':stone.mid,'--stone-delay':stone.delay} as CSSProperties} aria-hidden="true"><svg viewBox="0 0 80 84" focusable="false">
  <defs><linearGradient id={`${id}-body`} x1="0" y1="0" x2=".85" y2="1"><stop stopColor={stone.light}/><stop offset=".38" stopColor={stone.mid}/><stop offset="1" stopColor={stone.dark}/></linearGradient><linearGradient id={`${id}-shine`}><stop stopColor="white" stopOpacity="0"/><stop offset=".45" stopColor="white" stopOpacity=".07"/><stop offset=".5" stopColor="white" stopOpacity=".8"/><stop offset=".55" stopColor="white" stopOpacity=".07"/><stop offset="1" stopColor="white" stopOpacity="0"/></linearGradient><clipPath id={`${id}-clip`}><path d={stone.outline}/></clipPath></defs>
  <ellipse className="gem-art-shadow" cx="40" cy="79" rx="21" ry="2.5" fill={stone.mid} opacity=".15"/>
  <g className="gem-art-stone"><path d={stone.outline} fill={`url(#${id}-body)`} stroke={stone.light} strokeWidth="1.1" strokeLinejoin="round"/>
   <g clipPath={`url(#${id}-clip)`}>{stone.facets.map((path,index)=><path key={path} d={path} fill={index%3===0?'#fff':index%3===1?stone.dark:stone.light} fillOpacity={gem==='tiger-eye'?(index===1?.65:.4):index%3===0?.29:index%3===1?.27:.12} stroke={stone.light} strokeOpacity=".27" strokeWidth=".65"/>)}{gem==='tiger-eye'&&<path d="M-5 58Q29 28 84 20" stroke="#fff0ad" strokeWidth="3" strokeOpacity=".65" fill="none"/>}<path className="gem-art-shine" d="M-40-10H0L75 86H35Z" fill={`url(#${id}-shine)`}/></g>
   <path d={stone.outline} fill="none" stroke="white" strokeOpacity=".34" strokeWidth=".65" strokeLinejoin="round"/>
   <path className="gem-art-spark" d="M23 10 24.5 16.5 31 18 24.5 19.5 23 26 21.5 19.5 15 18 21.5 16.5Z" fill="white"/>
  </g>
 </svg></span>;
}
