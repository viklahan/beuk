import { describe, expect, it } from 'vitest';
import { readScript } from '../src/audiobook/reader';
import { cardinal, ordinal, roman, sayIt, year } from '../src/audiobook/spoken';
import type { Cast, Known, Line, Script } from '../src/audiobook/types';

/* Every sentence in this file was written for it. Nothing here comes from a published book. */

const read = (text: string, known?: Known[]): Script => readScript([{ id: 'c1', title: 'One', text }], known);
const lines = (s: Script): Line[] => s.sections.flatMap((x) => x.lines);
/** The line that holds these words. */
const line = (s: Script, words: string): Line => {
  const l = lines(s).find((x) => x.text.includes(words));
  if (!l) throw new Error('no line holds: ' + words);
  return l;
};
const cast = (s: Script, id: string): Cast => {
  const c = s.cast.find((x) => x.id === id);
  if (!c) throw new Error('nobody is called ' + id + ' among ' + s.cast.map((x) => x.id).join(', '));
  return c;
};
const joined = (s: Script, i = 0): string => s.sections[i]!.lines.map((l) => l.text).join('');

/** Plain repeatable randomness, so a failure can be run again. */
function dice(seed: number): (n: number) => number {
  let x = seed >>> 0 || 1;
  return (n) => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x % n; };
}

describe('the lines join back into the text', () => {
  const holds = (text: string): void => {
    const s = read(text);
    expect(joined(s)).toBe(text);
    const ids = new Set(s.cast.map((c) => c.id));
    expect(ids.has('narrator')).toBe(true);
    for (const l of lines(s)) { expect(l.text).not.toBe(''); expect(ids.has(l.who)).toBe(true); expect(l.why).not.toBe(''); }
    expect(new Set(lines(s).map((l) => l.id)).size).toBe(lines(s).length);
    for (const c of s.cast) expect(c.lines).toBe(lines(s).filter((l) => l.who === c.id).length);
  };

  it.each([
    ['nothing at all', ''],
    ['only blanks', ' \n\n\t \r\n'],
    ['straight marks', '"Sit down," said Oona. "You look ill."\n\n"I am," said Piet.\n'],
    ['curly marks', '\u201cSit down,\u201d said Oona. \u201cYou look ill.\u201d\n\n\u201cI am,\u201d said Piet.'],
    ['British single marks', '\u2018It\u2019s the boys\u2019 turn,\u2019 said Oona. \u2018Isn\u2019t it?\u2019\r\n\r\n\u2018No,\u2019 said Piet.'],
    ['angle marks', '\u00ab Sit down \u00bb, said Oona.\n\n\u00ab No \u00bb, said Piet.'],
    ['dialogue dashes', '\u2014Sit down, said Oona.\n\n\u2014No, said Piet.\n\n\u2014Please.'],
    ['marks inside marks', '"He said, \'Run,\'" Oona told them. "And I said, \'No.\'"'],
    ['a speech over several paragraphs', '"First we rowed," said Piet. "Then we swam.\n\n"Then it rained.\n\n"Then we slept."\n\nOona nodded.'],
    ['a mark that never closes', '"Sit down, said Oona.\n\nThe door shut. Piet sat.\n\n"No.'],
    ['a mark that never opened', 'Sit down," said Oona.\n\nNo." Piet stood.'],
    ['markup', '## The Mill\n\n*I must go*, she thought. **"No!"** cried _Oona_.\n\n***\n\n:::letter\nDear Piet,\n\nCome.\n:::\n\nEnd.[^1]'],
    ['no letters in it', '***\n\n"\n\n---\n\n\u2026'],
  ])('%s', (_, text) => holds(text));

  it('any jumble of words, marks and breaks', () => {
    const bits = ['"', '"', "'", '\u201c', '\u201d', '\u2018', '\u2019', '\u00ab', '\u00bb', '\u2014', '--', '\n', '\n\n', '\r\n\r\n', ' ', ' ', ' ', ', ', '. ', '? ', '! ', '\u2026', '*', '_', '**', '***', '# ', '> ', ':::letter\n', ':::\n',
      'Oona', 'Piet', 'Mrs. Lund', 'Dr. Lund', 'she', 'he', 'I', 'said', 'thought', 'whispered', 'the porter', 'a voice', 'over the radio', 'the phone rang', 'picked it up', 'Dear Oona,', 'Yours truly,', 'Chapter IV', '$4.50', '7:30', 'St.', '\ud83d\ude42', '\u00e9', '[^2]', '<b>', '(', ')', '\\', '\u200b', '\u00a0'];
    for (let seed = 1; seed <= 400; seed++) {
      const roll = dice(seed * 7919);
      let t = '';
      for (let n = roll(70); n > 0; n--) t += bits[roll(bits.length)]! + (roll(3) ? ' ' : '');
      holds(t);
    }
  });

  it('any jumble of characters', () => {
    const set = '"\'\u201c\u201d\u2018\u2019\u00ab\u00bb\u2014-.,!?:;*_#>~`[]()\\\n\r\t aAbBI1$%&\u0000\ud83d\ude42\u0301';
    for (let seed = 1; seed <= 400; seed++) {
      const roll = dice(seed * 104729);
      let t = '';
      for (let n = roll(120); n > 0; n--) t += set[roll(set.length)]!;
      holds(t);
    }
  });

  it('several sections, each on its own', () => {
    const texts = ['"Go," said Oona.\n', '', '\n\nPiet went. "Gone," he said.'];
    const s = readScript(texts.map((text, i) => ({ id: 's' + i, title: '', text })));
    texts.forEach((t, i) => expect(joined(s, i)).toBe(t));
  });
});

describe('who speaks', () => {
  it('takes a name from the tag, before or after the words, and gives the tag to the narrator', () => {
    const s = read('"The boat is in," said Oona.\n\nPiet said, "Then we are late."');
    expect(line(s, 'boat')).toMatchObject({ who: 'oona', sure: true });
    expect(line(s, 'boat').why).toContain('said Oona');
    expect(line(s, 'said Oona').who).toBe('narrator');
    expect(line(s, 'late')).toMatchObject({ who: 'piet', sure: true });
  });

  it('follows two people taking turns with no tags, and says when it guesses', () => {
    const s = read('"You sold the mill," said Oona.\n\n"I did," said Piet.\n\n"Without asking me?"\n\n"You were away."\n\n"I was at church, Piet."');
    expect(['mill', 'I did', 'asking', 'away', 'church'].map((w) => line(s, w).who)).toEqual(['oona', 'piet', 'oona', 'piet', 'oona']);
    for (const l of lines(s)) if (!l.sure) expect(l.why).toMatch(/^A guess: /);
  });

  it('keeps one speaker through a speech that runs over paragraphs', () => {
    const s = read('"It began in spring," said old Mr. Tarrant. "The river rose.\n\n"We took the children up the hill.\n\n"By morning the bridge was gone."\n\n"And then?" asked Lily.');
    expect(line(s, 'children')).toMatchObject({ who: 'mr-tarrant', sure: true });
    expect(line(s, 'bridge').who).toBe('mr-tarrant');
    expect(line(s, 'And then').who).toBe('lily');
  });

  it('hears British single marks round an apostrophe and a nested double', () => {
    const s = read("'I can't come,' said Pip. 'It's the boys' night.'\n\n'Then don't,' Rose said. 'Did you hear him? \"Never again,\" he said.'");
    expect(line(s, "can't come").who).toBe('pip');
    expect(line(s, "boys' night").who).toBe('pip');
    expect(line(s, 'Never again').who).toBe('rose');
  });

  it('reads speech set off by dashes and by angle marks', () => {
    const a = read('\u2014Come in, said Clara. The door is open.\n\n\u2014I have no time, said Hugh.');
    expect(line(a, 'Come in').who).toBe('clara');
    expect(line(a, 'said Clara').who).toBe('narrator');
    expect(line(a, 'no time').who).toBe('hugh');
    const b = read('\u00ab Come in \u00bb, said Clara.\n\n\u00ab I have no time \u00bb, said Hugh.');
    expect(line(b, 'Come in').who).toBe('clara');
    expect(line(b, 'no time').who).toBe('hugh');
  });

  it('leaves a title or a word held up in marks to the narrator', () => {
    const s = read('The so-called "expert" had never seen a horse. He called it "research."\n\n"I am ready," said the expert.');
    expect(line(s, 'so-called').who).toBe('narrator');
    expect(line(s, 'research').who).toBe('narrator');
    expect(line(s, 'I am ready').who).toBe('the-expert');
  });

  it('never claims to be sure when nobody has been named', () => {
    const s = read('"Is it far?"\n\n"Two miles."');
    for (const l of lines(s)) expect(l.sure).toBe(false);
  });

  it('gives a story told by "I" to the narrator, speeches and all', () => {
    const s = read('I had not seen my brother for ten years. "You look old," I said.\n\n"So do you, Frank," said Walter.\n\n"It is the sea, Walter," I told him.\n\n"Sit down, Frank," said Walter.');
    expect(line(s, 'You look old').who).toBe('narrator');
    expect(line(s, 'So do you').who).toBe('walter');
    expect(cast(s, 'narrator').aliases).toContain('Frank');
    expect(cast(s, 'narrator').evidence).toContain('\u201cI\u201d');
  });
});

describe('a story of a page or two', () => {
  const talk = (...paras: string[]): Script => read(paras.join('\n\n'));

  it("takes someone's sex from the very next sentence", () => {
    const s = talk('The plumber knelt by the sink.', '"This is older than me," said the plumber. She held up a length of pipe.', 'Tobias looked at it.', '"Can you mend it?" said Tobias.');
    expect(cast(s, 'the-plumber').sex).toBe('woman');
    expect(line(s, 'older than me').who).toBe('the-plumber');
  });

  it('follows two people who are only ever a role', () => {
    const s = talk('The tailor pinned the sleeve.', '"Stand still," said the tailor.', '"I am standing still," said the bridegroom.', '"You are breathing."', '"I have to breathe."', '"Not until Saturday," said the tailor.');
    expect(line(s, 'Stand still').who).toBe('the-tailor');
    expect(line(s, 'I am standing').who).toBe('the-bridegroom');
    expect(line(s, 'You are breathing').who).toBe('the-tailor');
    expect(line(s, 'have to breathe').who).toBe('the-bridegroom');
  });

  it('finds the person a voice belonged to once they come into sight', () => {
    const s = talk('"Is that you, Henrik?" said a voice from the cellar.', 'His sister came up the steps with a lamp.', '"It is only me," said Henrik.', '"You frightened me," said his sister.');
    expect(line(s, 'Is that you').who).toBe(line(s, 'You frightened').who);
    expect(line(s, 'only me').who).toBe('henrik');
  });

  it('joins a stranger to the name they give', () => {
    const s = talk('A boy in a wet coat stood on the step.', '"Who are you?" asked Mrs. Tarrant.', '"My name\u2019s Anders," said the boy.', '"Come in, Anders," said Mrs. Tarrant.', '"Thank you," said Anders.');
    expect(line(s, 'My name').who).toBe('anders');
    expect(line(s, 'Thank you').who).toBe('anders');
    expect(s.cast.filter((c) => c.id !== 'narrator')).toHaveLength(2);
  });

  it('does not give a speech to the person it calls by name', () => {
    const s = talk('Signe and Halvor carried the piano between them.', '"Left a little, Halvor."', '"This is left, Signe."', '"Your other left," said Signe.');
    expect(line(s, 'Left a little').who).toBe('signe');
    expect(line(s, 'This is left').who).toBe('halvor');
  });

  it('gives both speeches in one paragraph to one person', () => {
    const s = talk('"I sold it," said Oona. She did not look up. "I sold it on Monday."', '"You might have asked," said Piet.');
    expect(line(s, 'on Monday').who).toBe('oona');
    expect(line(s, 'might have asked').who).toBe('piet');
  });

  it('keeps a thought that its tag cuts in two with the one who thinks it', () => {
    const s = talk('Oona watched the door.', '*He knows,* Oona thought. *He has always known.*', '"Is anyone there?" said Piet.');
    expect(line(s, 'He knows')).toMatchObject({ who: 'oona', as: 'thought' });
    expect(line(s, 'always known')).toMatchObject({ who: 'oona', as: 'thought' });
    expect(line(s, 'Oona thought').who).toBe('narrator');
  });

  it('never gives "he said" to a Mrs. while a man is about', () => {
    const s = talk('Mrs. Tarrant had let the room to a man named Mr. Lund.', '"You have no luggage, Mr. Lund," she said.', '"No, madam," he said.');
    expect(line(s, 'no luggage').who).toBe('mrs-tarrant');
    expect(line(s, 'No, madam').who).toBe('mr-lund');
  });
});

describe('the cast', () => {
  const ward = 'Dr. Quill set down her bag. "Who found him?" she asked.\n\n"I did," said Tom Hale.\n\nThe doctor knelt. "And you moved nothing?" the doctor asked.\n\n"Nothing, Doctor," said Tom.\n\n"Good," Marian Quill said. She had never liked Tom.\n\nMrs. Hale came in from the yard. "Is he dead?" she whispered.\n\n"Yes," said Dr. Quill.';

  it('joins a title, a noun and a full name into one person', () => {
    const s = read(ward), q = cast(s, 'marian-quill');
    expect(q.aliases).toEqual(expect.arrayContaining(['Dr. Quill', 'The doctor']));
    expect(q.sex).toBe('woman');
    for (const w of ['moved nothing', 'Good', 'Yes']) expect(line(s, w).who).toBe('marian-quill');
    expect(s.cast.filter((c) => /quill|doctor/i.test(c.name))).toHaveLength(1);
  });

  it('keeps two people of one surname apart', () => {
    const s = read(ward);
    expect(line(s, 'I did').who).toBe('tom-hale');
    expect(line(s, 'Is he dead').who).toBe('mrs-hale');
    const t = read('Miss Agnes Lyle and Miss Rose Lyle lived in the lane.\n\n"A man is at the gate," said Agnes.\n\n"Send him away," said Miss Rose.');
    expect(line(t, 'gate').who).not.toBe(line(t, 'Send').who);
  });

  it('takes sex and age from the text alone, and from late in it', () => {
    const s = read('"Can I come?" asked Robin.\n\n"No," said Alex.\n\n"I can row," said Robin.\n\nAlex laughed. Robin was nine years old, and she could not swim.');
    expect(cast(s, 'robin')).toMatchObject({ sex: 'girl', age: 'child' });
    expect(cast(s, 'robin').evidence).toContain('9');
    const t = read('"Come in," said Maria.\n\n"Thank you," said Peter.');
    expect(cast(t, 'maria').sex).toBe('unknown');
    expect(cast(t, 'peter')).toMatchObject({ sex: 'unknown', age: 'unknown' });
  });

  it("lets the writer's own list win", () => {
    const s = read('"Hold the rope," said Mouse.\n\n"I have it," said Ellery Voss.\n\n"Good," said Mouse. She let go.', [{ name: 'Captain Ellery Voss', aliases: ['Ellery Voss'], pronouns: 'she/her' }, { name: 'Tomas Reed', aliases: ['Mouse'], pronouns: 'he/him' }]);
    expect(line(s, 'rope').who).toBe('tomas-reed');
    expect(cast(s, 'tomas-reed')).toMatchObject({ name: 'Tomas Reed', sex: 'man' });
    expect(line(s, 'I have it').who).toBe('captain-ellery-voss');
    expect(cast(s, 'captain-ellery-voss').sex).toBe('woman');
  });

  it('keeps the ids of lines whose words did not change', () => {
    const before = read('"One," said Oona.\n\n"Two," said Piet.'), after = read('Rain fell on the quay.\n\n"One," said Oona.\n\n"Two," said Piet.');
    expect(line(after, 'Two').id).toBe(line(before, 'Two').id);
    expect(read('"One," said Oona.\n\n"Two," said Piet.')).toEqual(before);
  });
});

describe('how it is said', () => {
  it('finds thoughts, with marks and without', () => {
    const s = read('Anna stood at the gate. I must go, she thought. The house was dark.\n\n"This is madness," she said to herself.\n\n"Hello?" said Anna.');
    expect(line(s, 'I must go')).toMatchObject({ who: 'anna', as: 'thought', sure: true });
    expect(line(s, 'I must go').text.trim()).toBe('I must go,');
    expect(line(s, 'she thought')).toMatchObject({ who: 'narrator', as: 'plain' });
    expect(line(s, 'madness').as).toBe('thought');
    expect(line(s, 'Hello').as).toBe('plain');
    expect(line(read('Anna stood at the gate. *He will never forgive me.* She knocked.'), 'forgive')).toMatchObject({ who: 'anna', as: 'thought' });
  });

  it('does not call plain telling a thought', () => {
    const s = read('Anna thought of the sea. She thought it was late, and she went home.');
    expect(lines(s).every((l) => l.who === 'narrator' && l.as === 'plain')).toBe(true);
  });

  it('finds letters read out and letters set out', () => {
    const s = read('Kate opened the envelope. The note said: "Meet me at nine."\n\nShe read it aloud. "Meet me at nine," she repeated.\n\n"Do not go," said Joe Marsh.\n\nDear Kate,\n\nI am sorry about the horse.\n\nYours truly,\nJoe Marsh');
    expect(lines(s).find((l) => l.text.includes('Meet me'))).toMatchObject({ who: 'narrator', as: 'letter' });
    expect(line(s, 'about the horse')).toMatchObject({ who: 'joe-marsh', as: 'letter' });
    expect(line(s, 'Do not go').as).toBe('plain');
  });

  it('gives a voice on the radio a place of its own in the cast', () => {
    const s = read('Captain Reyes leaned over the desk. "Base, do you read me?" said Reyes.\n\nA voice crackled over the radio. "Read you. Go ahead."\n\n"We are coming in," said Reyes.\n\n"Hold where you are," said the voice on the radio.');
    expect(line(s, 'Go ahead')).toMatchObject({ who: 'the-voice-on-the-radio', as: 'phone' });
    expect(line(s, 'Hold where')).toMatchObject({ who: 'the-voice-on-the-radio', as: 'phone' });
    expect(line(s, 'coming in')).toMatchObject({ who: 'reyes', as: 'plain' });
  });

  it('tells the far end of a phone call from the near one', () => {
    const s = read('Nora was drying the plates when the phone rang. She picked it up.\n\n"Hello?"\n\n"Is that Nora Pike?"\n\n"Speaking."\n\n"This is Sergeant Dunn. We have found your car."\n\nShe hung up. Ellis stood in the doorway.\n\n"Who was it?" said Ellis.');
    expect(line(s, 'Hello')).toMatchObject({ who: 'nora-pike', as: 'plain' });
    expect(line(s, 'Is that Nora')).toMatchObject({ who: 'sergeant-dunn', as: 'phone' });
    expect(line(s, 'Speaking')).toMatchObject({ who: 'nora-pike', as: 'plain' });
    expect(line(s, 'your car')).toMatchObject({ who: 'sergeant-dunn', as: 'phone' });
    expect(line(s, 'Who was it')).toMatchObject({ who: 'ellis', as: 'plain' });
  });

  it('hears whispers and shouts, also when the word comes after', () => {
    const s = read('"Get down!" Lee shouted. "Now!"\n\n"I hear you," said Mara.\n\n"Under the table," said Lee. His voice was barely a whisper.\n\n"He did not shout," Mara said.\n\n"Is it over?" she asked under her breath.\n\n"COME OUT OF THERE!" said Lee.');
    expect(line(s, 'Get down').as).toBe('shout');
    expect(line(s, 'Now!').as).toBe('shout');
    expect(line(s, 'I hear you').as).toBe('plain');
    expect(line(s, 'Under the table').as).toBe('whisper');
    expect(line(s, 'He did not shout').as).toBe('plain');
    expect(line(s, 'Is it over').as).toBe('whisper');
    expect(line(s, 'COME OUT')).toMatchObject({ as: 'shout', spoken: 'Come out of there!' });
  });

  it("keeps the speaker when they do another's voice", () => {
    const s = read('"Order, order!" said Tom in the judge\'s voice.\n\n"Do Mr. Bell," said Lucy.\n\n"I shall write to your father," Tom said, mimicking Mr. Bell.');
    expect(line(s, 'Order')).toMatchObject({ who: 'tom', as: 'impression' });
    expect(line(s, 'write to your father')).toMatchObject({ who: 'tom', as: 'impression' });
    expect(line(s, 'Do Mr. Bell').as).toBe('plain');
  });
});

describe('what the voice is given', () => {
  it.each([
    ['Dr. Quill lives on Mill Dr. near St. Anne\'s, at 14 Baker St.', 'Doctor Quill lives on Mill Drive near Saint Anne\'s, at fourteen Baker Street.'],
    ['He got off at Baker St. The rain fell.', 'He got off at Baker Street. The rain fell.'],
    ['Mr. and Mrs. Hale left.', 'Mister and Missus Hale left.'],
    ['No. 5 was shut. No. I said no.', 'Number five was shut. No. I said no.'],
    ['It cost $5.50, or \u00a31,200, or $3 million.', 'It cost five dollars and fifty cents, or one thousand two hundred pounds, or three million dollars.'],
    ['At 7:30 p.m. he left; at 7:05 and 7:00 she came.', "At seven thirty p.m. he left; at seven oh five and seven o'clock she came."],
    ['Born on June 5, 1944, or in 1905, or in 2012.', 'Born on June fifth, nineteen forty-four, or in nineteen oh five, or in twenty twelve.'],
    ['The 1920s, and 1914-18.', 'The nineteen twenties, and nineteen fourteen to eighteen.'],
    ['She was 21st of 2,500.', 'She was twenty-first of two thousand five hundred.'],
    ['Henry VIII, and World War II.', 'Henry the Eighth, and World War Two.'],
    ['\u201cBut I\u2014\u201d', 'But I\u2014'],
    ['She waited--then ran.', 'She waited \u2014 then ran.'],
    ['*Well . . .* maybe.', 'Well\u2026 maybe.'],
    ['He had read it. She will read it.', 'He had red it. She will read it.'],
    ['A lead pipe. They lead the way.', 'A led pipe. They lead the way.'],
    ['The path wound down to the sea. The wound healed.', 'The path wownd down to the sea. The wound healed.'],
    ['He took a bow in his bow tie.', 'He took a bough in his beau tie.'],
    ['It would tear the page. A tear fell. The wind rose.', 'It would tare the page. A tear fell. The wind rose.'],
    ['***', ''],
  ])('%s', (text, said) => expect(sayIt(text)).toBe(said));

  it('reads headings, Roman numerals with them', () => {
    expect(sayIt('CHAPTER IV', { heading: true })).toBe('Chapter Four');
    expect(sayIt('XII. THE LONG ROAD', { heading: true })).toBe('Twelve. The Long Road');
    const s = read('# Chapter IX\n\nIt rained.\n\n***\n\nIt stopped.');
    expect(line(s, 'Chapter')).toMatchObject({ who: 'narrator', spoken: 'Chapter Nine' });
    expect(line(s, '***').spoken).toBe('');
    expect(line(s, 'Chapter').pauseAfterMs).toBeGreaterThan(line(s, 'It rained').pauseAfterMs);
  });

  it('counts', () => {
    expect([0, 13, 40, 105, 1001, 21000].map(cardinal)).toEqual(['zero', 'thirteen', 'forty', 'one hundred and five', 'one thousand and one', 'twenty-one thousand']);
    expect([1, 2, 3, 12, 20, 31, 100].map(ordinal)).toEqual(['first', 'second', 'third', 'twelfth', 'twentieth', 'thirty-first', 'one hundredth']);
    expect([1066, 1800, 2000, 2007, 2026].map(year)).toEqual(['ten sixty-six', 'eighteen hundred', 'two thousand', 'two thousand and seven', 'twenty twenty-six']);
    expect(['IV', 'XIX', 'MCMXC'].map(roman)).toEqual([4, 19, 1990]);
  });
});

describe('a weak guess', () => {
  it('is marked for the narrator to read, and still says who it probably is; a sure line and the telling never are', () => {
    const s = read('Oona, Piet, Mrs. Lund and Reyes stood in the yard. The rain came down on all of them.\n\n"I never liked that dog."\n\n"Someone has to go," said Oona.\n\n"Not me," said Piet.\n\n"Nor me," said Mrs. Lund.\n\nReyes went in.');
    const weak = line(s, 'I never liked'), told = line(s, 'The rain came');
    expect(weak).toMatchObject({ sure: false, faint: true });
    expect(s.cast.some((c) => c.id === weak.who)).toBe(true);
    expect(weak.who).not.toBe('narrator');
    expect(line(s, 'Someone has to go').faint).toBeUndefined();
    expect(told.faint).toBeUndefined();
    for (const l of s.sections.flatMap((x) => x.lines)) if (l.faint) expect(l.sure).toBe(false);
  });
});

describe('speed', () => {
  it('reads a hundred thousand words in under three seconds', () => {
    const names = ['Oona', 'Piet', 'Mrs. Lund', 'Dr. Quill', 'Captain Reyes', 'Lily'], roll = dice(42);
    const chapter = (): string => {
      const out: string[] = [];
      for (let n = 0; n < 110; n++) {
        const who = names[roll(names.length)]!;
        out.push(roll(3) ? `"We should have gone at ${roll(12) + 1}:30," said ${who}. "The road is shut, and nobody will come for us before the morning."` : roll(2) ? '"You always say that, and you are always wrong."' : `${who} walked to the window and looked out at the rain. It had not stopped since the morning, and the river was over the road.`);
      }
      return out.join('\n\n');
    };
    const sections = Array.from({ length: 46 }, (_, i) => ({ id: 'c' + i, title: '', text: chapter() }));
    expect(sections.reduce((n, s) => n + s.text.split(/\s+/).length, 0)).toBeGreaterThan(100_000);
    const t = performance.now();
    readScript(sections);
    expect(performance.now() - t).toBeLessThan(3000);
  });

  it('a book pasted in as one paragraph does not stall, nor a line full of one abbreviation', () => {
    const one = ('"We should go," said Oona. Piet looked at the rain and did not answer her. "It is late," he said. ').repeat(3000);
    const t = performance.now();
    readScript([{ id: 'a', title: '', text: one }]);
    expect(performance.now() - t).toBeLessThan(6000);
    expect(sayIt('Dr. '.repeat(8000)).startsWith('Doctor Doctor')).toBe(true);
  });
});
