// Minimal, safe Markdown view: builds React elements (never innerHTML). Raw HTML in the source is
// shown as text. Links are kept only for https:/http:/mailto: and open in a new tab without opener.
const SAFE_LINK=/^(https?:|mailto:)/i;

function inline(text,key=0){
  const out=[];let rest=String(text),i=0;
  const re=/(`[^`]+`)|(\*\*[^*]+\*\*|__[^_]+__)|(\*[^*\s][^*]*\*|_[^_\s][^_]*_)|(\[[^\]]+\]\([^)\s]+\))/;
  while(rest){
    const m=re.exec(rest);
    if(!m){out.push(rest);break;}
    if(m.index)out.push(rest.slice(0,m.index));
    const t=m[0],k=key+'-'+(i++);
    if(m[1])out.push(<code key={k}>{t.slice(1,-1)}</code>);
    else if(m[2])out.push(<strong key={k}>{inline(t.slice(2,-2),k)}</strong>);
    else if(m[3])out.push(<em key={k}>{inline(t.slice(1,-1),k)}</em>);
    else{
      const lm=/^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(t);
      out.push(lm&&SAFE_LINK.test(lm[2])?<a key={k} href={lm[2]} target="_blank" rel="noopener noreferrer">{lm[1]}</a>:t);
    }
    rest=rest.slice(m.index+t.length);
  }
  return out;
}

export function Markdown({text}){
  const lines=String(text||'').replace(/\r\n?/g,'\n').split('\n');
  const blocks=[];let i=0,n=0;
  while(i<lines.length){
    const line=lines[i];
    if(/^```/.test(line)){
      const body=[];i++;
      while(i<lines.length&&!/^```/.test(lines[i]))body.push(lines[i++]);
      i++;blocks.push(<pre key={n++}><code>{body.join('\n')}</code></pre>);continue;
    }
    const h=/^(#{1,6})\s+(.*)$/.exec(line);
    if(h){const L='h'+Math.min(6,h[1].length+2);blocks.push(<L key={n++}>{inline(h[2])}</L>);i++;continue;}
    if(/^\s*([-*+]|\d+[.)])\s+/.test(line)){
      const ordered=/^\s*\d/.test(line),items=[];
      while(i<lines.length&&/^\s*([-*+]|\d+[.)])\s+/.test(lines[i]))items.push(lines[i++].replace(/^\s*([-*+]|\d+[.)])\s+/,''));
      const L=ordered?'ol':'ul';
      blocks.push(<L key={n++}>{items.map((t,j)=><li key={j}>{inline(t)}</li>)}</L>);continue;
    }
    if(/^>\s?/.test(line)){
      const q=[];while(i<lines.length&&/^>\s?/.test(lines[i]))q.push(lines[i++].replace(/^>\s?/,''));
      blocks.push(<blockquote key={n++}>{inline(q.join(' '))}</blockquote>);continue;
    }
    if(/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)){blocks.push(<hr key={n++}/>);i++;continue;}
    if(!line.trim()){i++;continue;}
    const p=[];while(i<lines.length&&lines[i].trim()&&!/^(#{1,6}\s|```|>|\s*([-*+]|\d+[.)])\s)/.test(lines[i]))p.push(lines[i++]);
    blocks.push(<p key={n++}>{inline(p.join(' '))}</p>);
  }
  return <div className="jv-md">{blocks}</div>;
}
