import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';

// 预习列表和生词本按实际卡片高度维护偏移。
export function WordWindow<T>({rows, render, rowKey}: {
  rows:T[]; render:(row:T, i:number)=>React.ReactNode;
  rowKey:(row:T)=>string;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const heights = useRef(new Map<string, number>());
  const [rev, bump] = useState(0);
  const [top, setTop] = useState(0);
  const offsets = useMemo(() => {
    const arr = [0];
    for (const row of rows) arr.push(arr[arr.length-1]! + (heights.current.get(rowKey(row)) ?? 142));
    return arr;
  },[rows,rev,rowKey]);
  const start = useMemo(()=>{
    let l=0, r=rows.length;
    while(l<r) {
      const m = (l+r) >>> 1;
      if(offsets[m+1]! <= top) l=m+1;
      else r=m;
    }
    return Math.max(0,l-4);
  },[top,offsets]);
  useLayoutEffect(()=>{
    const el=viewport.current;
    if(!el) return;
    const observer=new ResizeObserver(entries=>{
      let changed=false;
      for(const {target} of entries) {
        const key=(target as HTMLElement).dataset.row!;
        const h=Math.ceil(target.getBoundingClientRect().height);
        if(h && heights.current.get(key)!==h){heights.current.set(key,h); changed=true;}
      }
      if(changed) bump(r=>r+1);
    });
    el.querySelectorAll('[data-row]').forEach(n=>observer.observe(n));
    return ()=>observer.disconnect();
  },[rows,start]);
  return <div ref={viewport} className="tl-scroll max-h-[480px] overflow-y-auto px-3"
    style={{overflowAnchor:'none'}} onScroll={e=>setTop(e.currentTarget.scrollTop)}>
    <div style={{height:offsets[rows.length],position:'relative'}}>
      <div style={{position:'absolute',left:0,right:0,top:offsets[start]}}>
        {rows.slice(start,start+20).map((row,index)=>
          <div className="pt-2.5" data-row={rowKey(row)} key={rowKey(row)}>{render(row,start+index)}</div>)}
      </div>
    </div>
  </div>;
}
