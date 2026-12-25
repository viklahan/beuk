/**
 * Fonts somebody has already mapped: slot (hexadecimal) = visual label. R stands for the reph, H for the hook.
 *
 * Adapted from the npm package legacy-font-converter 0.4.0, MIT licence, copyright (c) 2026 SmallSEOToolsPro, portions
 * copyright (c) 2026 BharatType (Kruti Dev table), portions copyright (c) 2026 Manoj Kumar Thapa (Preeti glyph data).
 * The licence text is in LICENSE-tables.txt beside this file.
 */
import { HOOK, REPH } from "./compose.js";

export interface KnownTable { name: string; key: string; map: Map<number, string> }

const RAW: { name: string; key: string; map: string }[] = [
  {
    name: "Kruti Dev 010",
    key: "krutidev",
    map: "76=अ 62=इ 6d=उ c5=ऊ 2c=ए 5f=ऋ 64=क 44=क् 5b=ख् 78=ग 58=ग् 3f=घ् b3=ङ 70=च 50=च् 4e=छ 74=ज 54=ज् 3e=झ f7=झ् a5=ञ 56=ट 42=ठ 4d=ड 3c=ढ 2e=ण् 72=त 52=त् 46=थ् 6e=द 2f=ध् 75=न 55=न् 69=प 49=प् 51=फ b6=फ् 63=ब 43=ब् 48=भ् 65=म 45=म् 3b=य b8=य् 6a=र 79=ल 59=ल् 47=ळ 6f=व 4f=व् 27=श् 22=ष् 6c=स 4c=स् 67=ह d9=त्त् e4=क्त 2013=दृ 2014=कृ e9=न्न 2122=न्न् e0=ह्न e1=ह्य e2=हृ e3=ह्म ba=ह् ed=द्द 7b=क्ष् 3d=त्र ab=त्र् 7c=द्य 4b=ज्ञ 7d=द्व 4a=श्र d8=क्र dd=फ्र e6=द्र e7=प्र 23=रु 3a=रू f4=क्क ea=ट्ट eb=ट्ठ ec=ड्ड ef=ड्ढ 29=द्ध 7a=्र ee=्य 201a=ॉ 6b=ा 68=ी 71=ु 77=ू 60=ृ 73=े 53=ै 61=ं a1=ँ 25=ः 57=ॅ 2022=ऽ 7e=् 2b=़ e5=० 192=१ 201e=२ 2026=३ 2020=४ 2021=५ 2c6=६ 2030=७ 160=८ 2039=९ 152=॰ 41=। 2d=. 26=- 5d=, 40=/ bc=( bd=) bf={ c0=} be== 28=; 5c=? 5e=‘ 2a=’ de=“ df=” 2018=\" 201c=' c3=ई a3=ख c4=घ cb=ध् e8=ध् d2=भ c1=प्र c8=ीं cc=द्द cd=ट्ट ce=ट्ठ cf=ड्ड d1=कृ d3=्य d4=ड्ढ d6=झ् dc=श् aa=्र 178=त्त् a2=े a8=ो a9=ौ b7=ऽ 2219=ऽ f1=॰ 2019=\" 201d=' ca=ीR b1=Rं 5a=R 66=ि c6=िR c7=िं c9=िRं",
  },
  {
    name: "DevLys 010",
    key: "devlys",
    map: "76=अ 62=इ 6d=उ c5=ऊ 2c=ए 5f=ऋ 64=क 44=क् 5b=ख् 78=ग 58=ग् 3f=घ् b3=ङ 70=च 50=च् 4e=छ 74=ज 54=ज् 3e=झ f7=झ् a5=ञ 56=ट 42=ठ 4d=ड 3c=ढ 2e=ण् 72=त 52=त् 46=थ् 6e=द 2f=ध् 75=न 55=न् 69=प 49=प् 51=फ b6=फ् 63=ब 43=ब् 48=भ् 65=म 45=म् 3b=य b8=य् 6a=र 79=ल 59=ल् 47=ळ 6f=व 4f=व् 27=श् 22=ष् 6c=स 4c=स् 67=ह d9=त्त् e4=क्त 2013=दृ 2014=कृ e9=न्न 2122=न्न् e0=ह्न e1=ह्य e2=हृ e3=ह्म ba=ह् ed=द्द 7b=क्ष् 3d=त्र ab=त्र् 7c=द्य 4b=ज्ञ 7d=द्व 4a=श्र d8=क्र dd=फ्र e6=द्र e7=प्र 23=रु 3a=रू f4=क्क ea=ट्ट eb=ट्ठ ec=ड्ड ef=ड्ढ 29=द्ध 7a=्र ee=्य 201a=ॉ 6b=ा 68=ी 71=ु 77=ू 60=ृ 73=े 53=ै 61=ं a1=ँ 25=ः 57=ॅ 2022=• 7e=् 2b=़ e5=० 192=१ 201e=२ 2026=३ 2020=४ 2021=५ 2c6=६ 2030=७ 160=८ 2039=९ 152=० 41=। 2d=. 26=- 5d=, 40=/ bc=( bd=) bf={ c0=} be== 28=; 5c=? 5e=‘ 2a=’ de=“ df=” 2018=‘ 201c=भ c3=ई a3=ख c4=घ cb=ध् e8=ध् d2=भ c1=प्र c8=ीं cc=द्द cd=ट्ट ce=ट्ठ cf=ड्ड d1=कृ d3=्य d4=ड्ढ d6=झ् dc=श् aa=्र 178=त्त् a2=े a8=ो a9=ौ b7=ऽ 2219=ऽ f1=॰ 2019=श् 201d=” ca=ीR b1=Rं b4=ञ f8={ 5a=R 66=ि c6=िR c7=िं c9=िRं",
  },
  {
    name: "Chanakya",
    key: "chanakya",
    map: "a5=अ a7=इ a9=उ aa=ऊ ab=ऋ ac=ॠ ad=ऌ b0=ए b9=ख bb=ग be=ङ bf=च c0=छ c1=ज c5=ट c6=ठ c7=ड c9=ढ cc=त cd=थ ce=द cf=ध d9=न c2=प d5=ब d6=भ d7=म d8=य dc=ल dd=ळ df=व e1=ष e2=स e3=ह fd=्र 43=ष्ट 68=द्ध 52=क्र 42=क्च 44=ष्ठ 45=श्व 46=स्न 49=ढ्ढ 4a=छ्व 4b=्य 4c=रु 4d=रू 4e=हृ 4f=ह्र 50=क्क 51=क्त 54=ञ्ज 56=ङ्क 57=ङ्ख 58=ङ्ग 59=ङ्घ 5e=ट्ट 5f=ट्ठ 60=क्व 61=ड्ड 62=ड्ढ 64=स्र 65=द्ग 66=द्घ 67=द्द 69=द्ब 6a=द्भ 6b=द्म 6c=द्य 6d=द्व 6e=ठ्ठ 70=श्च 71=ह्न 73=ह्य 74=ह्ल 75=ह्व 23=प्त 25=त्न 40=ञ्च 201e=ल्ल a6=ष्ट्व a8=ङ्क्ष af=ख्न b5=द्ब्र ba=ख्र f6=ह्ण e6=ा e8=ी e9=ु ea=ू eb=ृ ec=ॄ ed=ॢ f0=े f1=ै f4=ो f5=ौ f2=ॅ b4=ं a1=ँ b8=़ f7=् f9=ऽ d0=। 48=॥ d1=: d2=‘ d3=’ 30=० 31=१ 32=२ 33=३ 34=४ 35=५ 36=६ 37=७ 38=८ 39=९ ae=0 76=1 77=2 78=3 79=4 7a=5 7b=6 7c=7 7d=8 7e=9 20ac=क् 81=ख् 201a=ग् 192=घ् 2018=च् 201c=च्च् 2019=ज् 201d=ज्ज् db=झ् 2020=ञ् 2021=ण् 2c6=त् 2030=थ् 160=ध् 2039=न् f3=न्न् 152=प् 8d=फ् 17d=ब् 8f=भ् 90=म् c4=य् cb=ल् c3=व् e0=श् 63=ष् 53=स् b1=ह् ca=ज़् 17e=त्त् 178=श्र् ff=क्ष् 2dc=त्र् 2122=ज्ञ् 72=ह्म् b7=क da=र c8=फ 6f=श 47=त्र 41=्र fe=्र bc=द b6=ल 2026=ज् b3=श् e4=ु e5=ू d4=े a2=ं e003=ç 5a=Rं a4= 55= e7=ि fc=R",
  },
  {
    name: "Walkman Chanakya 905",
    key: "walkmanchanakya",
    map: "76=अ 62=इ 6d=उ bd=ऋ 2c=ए 64=क 78=ग b3=ङ 70=च 4e=छ 74=ज 3e=झ a5=ञ 56=ट 42=ठ 4d=ड 3c=ढ 72=त 6e=द 2f=ध 75=न 69=प 51=H 63=ब 65=म 3b=य 6a=र 79=ल 47=ळ 6f=व 6c=स 67=ह 44=क् 5b=ख् 58=ग् 3f=घ् 50=च् 54=ज् f7=झ् 2e=ण् 52=त् 46=थ् e8=ध् 55=न् 49=प् b6=फ् 43=ब् 48=भ् 45=म् b8=य् 59=ल् 4f=व् 27=श् 22=ष् 4c=स् ba=ह् 7b=क्ष् ab=त्र् d9=त्त् 2122=न्न् bc=द्ध df=ह्र e4=क्त e9=न्न 4b=ज्ञ 4a=श्र d8=क्र 7c=द्य 7d=द्व ed=द्द e6=द्र e0=ह्न e1=ह्य e2=हृ e3=ह्म ea=ट्ट eb=ट्ठ ec=ड्ड ef=ड्ढ dd=फ्र 2013=दृ 2014=कृ 23=रु 3a=रू 6b=ा 68=ी c8=ीं 71=ु 77=ू 60=ृ 73=े 53=ै 201a=ॉ 57=ॅ 61=ं a1=ँ 25=ः 7e=् 7a=्र 2b=़ ee=्य e5=० 192=१ 201e=२ 2026=३ 2020=४ 2021=५ 2c6=६ 2030=७ 160=८ 2039=९ 41=। 5c=? 5d=, 2d=. 26=- bf={ c0=} be== 5e=‘ 2a=’ de=“ 152=॰ 40=/ b7=ऽ b1=Zं 5a=R 66=ि",
  },
  {
    name: "Preeti",
    key: "preeti",
    map: "63=अ 4f=इ 70=उ 43=ऋ 50=ए 73=क 76=ख 75=ग 33=घ aa=ङ 72=च 35=छ 68=ज b4=झ 60=ञ 36=ट 37=ठ 38=ड 39=ढ 74=त 79=थ 62=द 77=ध 67=न 6b=प 61=ब 65=भ 64=म 6f=य 2f=र a9=र 6e=ल 6a=व 7a=श 3b=स 78=ह 53=क् 56=ख् 55=ग् a3=घ् 52=च् 48=ज् 2030=झ् a4=झ् 7e=ञ् 30=ण् 54=त् 59=थ् 57=ध् 47=न् 4b=प् 2c6=फ् 41=ब् 45=भ् 44=म् 4e=ल् 4a=व् 5a=श् 69=ष् 3a=स् 58=ह् 49=क्ष् 31=ज्ञ a1=ज्ञ् 3e=श्र 71=त्र 51=त्त 152=त्त् 32=द्द 34=द्ध 42=द्य e5=द्व df=द्म 203a=द्र a2=द्घ cd=ङ्क ce=ङ्ख cb=ङ्ग 2039=ङ्घ b0=ङ्ढ a7=ट्ट dd=ट्ठ b6=ठ्ठ 2022=ड्ड cc=न्न 201e=ध्र 3f=रु bf=रू c5=हृ 7c=्र ab=्र d8=्य a5=ऱ् 66=ा 4c=ी 27=ु 22=ू 5b=ृ 2018=ॅ 5d=े 7d=ै 2b=ं 46=ँ 4d=ः 5c=् 2dc=ऽ e7=ॐ 29=० 21=१ 40=२ 23=३ 24=४ 25=५ 5e=६ 26=७ 2a=८ 28=९ 2e=। 2d=( 5f=) 3d=. 3c=? f7=/ db=! dc=% d9=; b1=+ d6== 2026=‘ da=’ e6=“ c6=” d2=… 2013=- 7b=R 6c=ि 6d=H",
  },
  {
    name: "Kantipur",
    key: "kantipur",
    map: "63=अ 4f=इ 70=उ 43=ऋ 50=ए 73=क 76=ख 75=ग 33=घ aa=ङ 72=च 35=छ 68=ज b4=झ 60=ञ 36=ट 37=ठ 38=ड 39=ढ 74=त 79=थ 62=द 77=ध 67=न 6b=प 2da=फ 61=ब 65=भ 64=म 6f=य 2f=र b5=र ae=र a9=र c2=र 2122=र 6e=ल 6a=व 7a=श c8=ष 3b=स 78=ह 53=क् 56=ख् 55=ग् a3=घ् 52=च् 48=ज् 2030=झ् a4=झ् 7e=ञ् 30=ण् 54=त् 59=थ् 57=ध् 47=न् 4b=प् ba=फ् ce=फ् cf=फ् 2c6=फ् f000=फ् 41=ब् 45=भ् 44=म् f8=य् 4e=ल् 4a=व् 5a=श् 69=ष् 3a=स् 2248=ह् 22f2=ह् d4=क्ष 49=क्ष् 31=ज्ञ a1=ज्ञ् 3e=श्र 2d8=श्र् 71=त्र 153=त्र् 51=त्त 152=त्त् 32=द्द 34=द्ध 42=द्य e5=द्व df=द्म 131=द्र a2=द्घ cd=ङ्क 25ca=ङ्ख cb=ङ्ग a8=ङ्ग 2039=ङ्घ b0=ड्ढ a7=ट्ट dd=ट्ठ f002=ट्ठ b6=ठ्ठ 2022=ड्ड cc=न्न 201e=ध्र 3f=रु bf=रू 58=हृ c5=हृ 7c=्र ab=्र d8=्य a5=ऱ् de=़ 66=ा 46=ा 4c=ी 27=ु 22=ू 5b=ृ 2018=ॅ 5d=े 7d=ै 2b=ं 201c=ँ 5c=् 2dc=ऽ 203a=ऽ e7=ॐ 29=० 21=१ 40=२ 23=३ 24=४ 25=५ 5e=६ 26=७ 2a=८ 28=९ 2e=। 2d=( 2010=( 5f=) 3d=. 2265=. 3c=? f7=/ 2020=! db=! 2044=! 3c0=! 4d=: dc=% 221e=% d9=; 2264=; b1=+ d6== 2260== 2026=‘ da=’ e6=“ c6=” d2=… ac=… 2013=- 7b=R 6c=ि 6d=H",
  },
];

export const KNOWN_TABLES: KnownTable[] = RAW.map((t) => ({
  name: t.name,
  key: t.key,
  map: new Map(t.map.split(" ").map((e) => {
    const i = e.indexOf("=");
    const l = e.slice(i + 1);
    // the Latin letters R and H never appear as labels in these tables
    return [parseInt(e.slice(0, i), 16), l.replace("R", REPH).replace("H", HOOK)] as const;
  })),
}));

/** The table a font's name points to. Families share one layout: Kruti Dev 010, 011, 050 and so on. */
export function tableNamed(name: string): KnownTable | undefined {
  const n = name.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (/walkman|chanakya905/.test(n)) return KNOWN_TABLES.find((t) => t.key === "walkmanchanakya");
  return KNOWN_TABLES.find((t) => n.includes(t.key));
}

// Windows keeps these characters in slots 0x80 to 0x9f; tables name the character, files name either
const WINDOWS = "\u20ac\x81\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\x8d\u017d\x8f\x90\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\x9d\u017e\u0178";
/** What a table says a slot or character stands for. */
export function labelIn(t: KnownTable, code: number): string | undefined {
  return t.map.get(code) ?? (code >= 0x80 && code < 0xa0 ? t.map.get(WINDOWS.charCodeAt(code - 0x80)) : undefined);
}
