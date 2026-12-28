/* STAND-IN. The real reader (who speaks each line, and how) is built apart and takes this file's place: same name, same
   call. This one knows only `"…" said Name`, so that the maker can be run and tested before it. */
import type { Cast, Known, Line, Script, SectionIn } from './types';

const SAID = /^\s*(?:said|asked|cried|whispered)\s+(\p{Lu}\p{L}+)|^\s*(\p{Lu}\p{L}+)\s+(?:said|asked|cried|whispered)/u;
export function readScript(sections: SectionIn[], _known: Known[] = []): Script {
  const cast = new Map<string, Cast>([['narrator', { id: 'narrator', name: 'Narrator', aliases: [], sex: 'unknown', age: 'unknown', evidence: '', lines: 0 }]]);
  const out = sections.map((s) => {
    const lines: Line[] = [];
    const add = (text: string, who: string, sure: boolean, why: string, pause: number): void => {
      if (!cast.has(who)) cast.set(who, { id: who, name: who[0]!.toUpperCase() + who.slice(1), aliases: [], sex: 'unknown', age: 'unknown', evidence: '', lines: 0 });
      cast.get(who)!.lines++;
      const spoken = text.replace(/^\s*#+\s/, '').replace(/[*_\u201c\u201d"]/g, '').trim();
      lines.push({ id: `${s.id}-${lines.length}`, who, text, spoken: /[\p{L}\p{N}]/u.test(spoken) ? spoken : '', as: 'plain', sure, why, pauseAfterMs: pause });
    };
    for (const para of s.text.match(/[^\n]+\n*|\n+/g) ?? []) {
      const parts = para.split(/([\u201c"][^\u201c\u201d"]+[\u201d"])/).filter(Boolean);
      parts.forEach((p, i) => {
        const m = SAID.exec(parts[i + 1] ?? ''), last = i === parts.length - 1, talk = /^[\u201c"]/.test(p);
        const pause = !last ? 150 : /^\s*\*\*\*/.test(para) ? 1500 : /^#/.test(para) ? 1200 : 600;
        add(p, talk && m ? (m[1] ?? m[2])!.toLowerCase() : 'narrator', !talk || !!m, talk ? (m ? 'the words after it say so' : 'no name beside it') : 'told, not spoken', pause);
      });
    }
    return { id: s.id, title: s.title, lines };
  });
  return { cast: [...cast.values()], sections: out };
}
