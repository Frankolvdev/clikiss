'use client';
import {useEffect,type RefObject} from 'react';
import type {DataTableRef} from 'datatables.net-react';
export function useTableResize(table:RefObject<DataTableRef|null>,container:RefObject<HTMLElement|null>){
 useEffect(()=>{
  const root=container.current;if(!root)return;let frame=0,lastWidth=-1;
  const adjust=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{const api=table.current?.dt();api?.columns.adjust();api?.responsive.recalc();});};
  const observer=new ResizeObserver(entries=>{const width=Math.round(entries[0]?.contentRect.width??0);if(width===lastWidth||width<1)return;lastWidth=width;adjust();});
  observer.observe(root);const api=table.current?.dt();api?.on('draw.adminWidth',adjust);adjust();
  return()=>{observer.disconnect();cancelAnimationFrame(frame);api?.off('draw.adminWidth',adjust);};
 },[table,container]);
}
