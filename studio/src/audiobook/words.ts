/* The word lists the audiobook's reader works from. General English, not taken from any book. */

export const set = (s: string): Set<string> => new Set(s.trim().split(/\s+/));

/** Verbs that say someone spoke, wherever they stand by a speech. */
export const SAY = set(`
said says say asked asks ask replied replies reply answered answers answer cried cries exclaimed exclaims whispered whispers
shouted shouts yelled yells screamed screams murmured murmurs muttered mutters mumbled mumbles called calls told tells
continued continues added adds went began begins begun remarked remarks observed observes returned rejoined retorted responded
responds declared declares announced announces suggested suggests repeated repeats insisted insists demanded demands inquired
enquired inquires enquires explained explains agreed agrees admitted admits protested protests objected objects interrupted
interrupts interposed pleaded pleads begged begs urged urges warned warns ordered commanded commented comments concluded
stammered stuttered faltered gasped gasps groaned moaned sobbed wailed growled snarled snapped barked hissed breathed croaked
squeaked squealed shrieked bellowed roared bawled hollered thundered boomed drawled lied joked teased mused reflected
pondered wondered wonders thought thinks assured assented echoed ejaculated proceeded resumed pursued persisted prompted
queried questioned quoted read recited reminded reported resounded scolded sneered stated summarized swore
affirmed confessed confided conceded acknowledged apologised apologized argued boasted broke burst chimed chirped complained
countered corrected cautioned challenged coaxed cooed crooned cursed cut deadpanned denied elaborated expostulated
finished offered opined piped promised pronounced proposed put quavered quipped rasped reasoned reassured recalled
remonstrated replied requested sang shot sighed snorted spat spluttered sputtered tried uttered ventured volunteered vowed
wheezed whimpered whined whooped yelped translated informed implored hazarded greeted grumbled grunted growled mouthed noted
nagged chattered counselled counseled advised advises addressed soothed supplied mimicked imitated spoke speaks threatened
taunted chided jeered jested gabbled blurted babbled bleated blustered bantered enthused fumed intoned lisped slurred
chorused entreated besought beseeched interjected interpolated invited invoked bade directed instructed dictated typed signed radioed phoned texted
wrote writes screeched guessed decided supposed figured consoled comforted congratulated complimented encouraged
`);

/** Verbs that only sit by a speech when a comma ties them to it: "Yes," he nodded. */
export const GESTURE = set(`
smiled smiles laughed laughs grinned grins nodded nods frowned frowns shrugged shrugs chuckled chuckles giggled giggles
winced beamed scowled smirked gulped sniffed sniffled wept coughed panted pouted blushed winked glared shivered shuddered
yawned grimaced hesitated paused trembled snickered sniggered tittered cackled swallowed choked gestured hummed purred
simpered leered flushed stared blinked pointed waved
`);

export const WHISPER = set('whispered whispers whispering whisper breathed breathes mouthed');
export const SHOUT = set(`shouted shouts shouting shout yelled yells yelling yell screamed screams screaming scream bellowed bellows
bellowing bellow roared roars roaring roar hollered bawled bawling shrieked shrieks shrieking shriek thundered screeched`);
export const THINK = set('thought thinks wondered wonders mused reflected pondered');
export const READ = set('read reads reading');
export const MIMIC = set('mimicked mimicking mimicks mimics imitated imitating imitates impersonated impersonating parroted parroting aped aping');

export const TITLE_M = set(`mr mr. mister mistah mistuh sir lord master monsieur m. mm. signor signore señor senor herr don uncle brother king prince duke
count baron earl marquis viscount father grandfather grandpa squire gaffer friar monk`);
export const TITLE_F = set(`mis' mrs mrs. miss ms ms. lady madame mme mme. mademoiselle mlle mlle. signora signorina señora señorita senora
senorita frau fraulein fräulein aunt auntie aunty sister queen princess duchess countess baroness marchioness viscountess
mother grandmother grandma granny gran dame mistress nurse nanny`);
export const TITLE_N = set(`dr dr. doctor captain capt capt. colonel col col. major general gen gen. lieutenant lt lt. sergeant sgt sgt. corporal
private commander admiral inspector detective officer constable superintendent sheriff deputy marshal chief professor prof prof.
judge justice reverend rev rev. pastor vicar bishop archdeacon canon rabbi president senator governor mayor minister chancellor
ambassador agent coach cousin saint st st. comrade citizen president chairman emperor pope cardinal emir sheikh nawab begum`);
/** Titles that stand before a first name, not a surname. */
export const TITLE_FIRST = set(`sir lady aunt auntie aunty uncle king queen prince princess brother sister master don father mother emperor pope
saint st st. cousin nurse nanny dame friar`);
export const isTitle = (w: string): boolean => TITLE_M.has(w) || TITLE_F.has(w) || TITLE_N.has(w);

const TITLE_SAME: Record<string, string> = {
  'mr.': 'mr', mister: 'mr', mistah: 'mr', mistuh: 'mr', "mis'": 'mrs', 'mrs.': 'mrs', 'ms.': 'ms', 'dr.': 'dr', doctor: 'dr', capt: 'captain', 'capt.': 'captain', col: 'colonel', 'col.': 'colonel',
  gen: 'general', 'gen.': 'general', lt: 'lieutenant', 'lt.': 'lieutenant', sgt: 'sergeant', 'sgt.': 'sergeant', prof: 'professor', 'prof.': 'professor',
  rev: 'reverend', 'rev.': 'reverend', 'mme.': 'madame', mme: 'madame', 'mlle.': 'mademoiselle', mlle: 'mademoiselle', 'm.': 'monsieur', auntie: 'aunt',
  aunty: 'aunt', st: 'saint', 'st.': 'saint', signore: 'signor',
};
export const sameTitle = (w: string): string => TITLE_SAME[w] ?? w;

/** Words for a person, with what they say of sex and age: m/f/-, then c(hild) y(oung) a(dult) o(ld) or -. */
export const PERSON_NOUN: ReadonlyMap<string, string> = new Map(
  `man:ma woman:fa boy:mc girl:fc lad:my lass:fy child:-c kid:-c baby:-c toddler:-c infant:-c teenager:-y youth:my youngster:-c gentleman:ma lady:fa
  fellow:ma chap:ma bloke:ma guy:ma dude:ma stranger:-- husband:ma wife:fa widow:fa widower:ma bride:fa groom:ma bridegroom:ma
  father:ma mother:fa dad:ma mum:fa mom:fa mama:fa mamma:fa papa:ma daddy:ma mummy:fa mommy:fa son:m- daughter:f- brother:m- sister:f-
  uncle:ma aunt:fa nephew:m- niece:f- cousin:-- grandfather:mo grandmother:fo grandpa:mo grandma:fo granny:fo gran:fo granddad:mo grandson:m-
  granddaughter:f- friend:-- companion:-- neighbour:-a neighbor:-a guest:-- visitor:-- host:ma hostess:fa landlord:ma landlady:fa
  waiter:ma waitress:fa barman:ma barmaid:fa bartender:-a butler:ma maid:f- housemaid:f- footman:ma servant:-- cook:-a housekeeper:fa
  gardener:-a porter:ma driver:-a coachman:ma cabman:ma conductor:-a guard:-a clerk:-a shopkeeper:-a shopman:ma assistant:-- secretary:-a manager:-a
  doctor:-a nurse:-a surgeon:-a dentist:-a lawyer:-a solicitor:-a barrister:-a attorney:-a judge:-a policeman:ma policewoman:fa constable:-a
  inspector:-a detective:-a sergeant:-a officer:-a captain:-a colonel:-a general:-a major:-a lieutenant:-a corporal:-a soldier:-a sailor:-a pilot:-a
  teacher:-a schoolmaster:ma schoolmistress:fa headmaster:ma headmistress:fa professor:-a student:-y pupil:-- governess:fa tutor:-a librarian:-a
  priest:ma vicar:ma curate:ma parson:ma clergyman:ma bishop:ma minister:-a monk:ma nun:fa rabbi:-a pastor:-a reverend:-a
  king:ma queen:fa prince:m- princess:f- duke:ma duchess:fa lord:ma count:ma countess:fa baron:ma baroness:fa squire:ma knight:ma emperor:ma
  farmer:-a shepherd:-- blacksmith:ma baker:-a butcher:-a miller:-a carpenter:-a mechanic:-a engineer:-a fisherman:ma hunter:-a tailor:-a barber:-a
  messenger:-- postman:ma reporter:-a journalist:-a editor:-a writer:-a author:-a poet:-a painter:-a artist:-a actor:-a actress:fa singer:-a
  thief:-- robber:-a prisoner:-- burglar:-a killer:-a witness:-- patient:-- customer:-- passenger:-- traveller:-a traveler:-a beggar:-a
  witch:f- wizard:m- giant:m- dwarf:-- fairy:f- ghost:-- robot:-- voice:-- boss:-a chief:-a leader:-a president:-a mayor:-a senator:-a governor:-a
  operator:-- announcer:-a dispatcher:-a receptionist:-a paramedic:-a medic:-a agent:-a spy:-a commander:-a chairman:ma speaker:-- foreman:ma
  usher:-- steward:ma stewardess:fa attendant:-- cashier:-- salesman:ma saleswoman:fa shopgirl:fy newcomer:-- intruder:-- foreigner:-a
  elder:-o crone:fo hag:fo creature:-- animal:-- nanny:fa vet:-a coach:-a jailer:-a gaoler:-a magistrate:-a coroner:-a warden:-a ranger:-a
  caretaker:-a janitor:-a doorman:ma bellboy:m- bouncer:ma cop:-a trooper:-a deputy:-a sheriff:-a marshal:-a hostler:ma ostler:ma groomsman:ma
  bandit:-a pirate:-a chef:-a architect:-a scientist:-a technician:-a chauffeur:ma bookseller:-a innkeeper:-a publican:-a banker:-a broker:-a
  courier:-- plumber:-a electrician:-a cabbie:-a hiker:-- tourist:-- tenant:-- lodger:-- keeper:-- gatekeeper:-a caller:-- interviewer:-a translator:-a interpreter:-a
  pharmacist:-a photographer:-a accountant:-a cleaner:-a lifeguard:-- bodyguard:-a guide:-- trainer:-a referee:-a skipper:-a helmsman:ma navigator:-a crewman:ma astronaut:-a
  orderly:-- matron:fa midwife:fa therapist:-a psychiatrist:-a psychologist:-a headteacher:-a hermit:-- weaver:-- merchant:-a trader:-a peddler:-a pedlar:-a vendor:-a grocer:-a
  florist:-a jeweller:-a jeweler:-a rider:-- archer:-- warrior:-- sentry:-- guardsman:ma swordsman:ma assassin:-a mercenary:-a sorcerer:m- sorceress:f- priestess:f- elf:-- goblin:--
  android:-- alien:-- boatman:ma ferryman:ma nursemaid:f- orphan:-- roommate:-- flatmate:-- classmate:-- colleague:-- intern:-- celebrant:-a buyer:-- seller:--`
    .trim().split(/\s+/).map((x) => x.split(':') as [string, string]),
);

export const KIN = set(`father mother dad mum mom mama mamma papa daddy mummy mommy son daughter brother sister uncle aunt nephew niece cousin
grandfather grandmother grandpa grandma granny gran granddad grandson granddaughter husband wife`);

/** What people do and things do not: "Mei laughed", "Joel nodded". */
export const DEED = set(`laughed smiled grinned nodded frowned sighed shrugged winced blushed sat stood knelt leaned leant looked stared glanced gazed watched listened wept cried
walked ran climbed swallowed blinked yawned thought felt knew wanted wished hoped remembered forgot wondered decided picked poured drank ate drove wrote read slept woke knocked waved
bowed hesitated paused turned reached grabbed handed folded crossed shook lowered raised closed opened put took held gave sipped undressed dressed pulled pushed tried refused agreed arrived spoke lay dropped got`);

/** Nouns that say little more than "a person". */
export const GENERIC = /^(?:man|woman|boy|girl|lady|gentleman|fellow|lad|lass|child|person|friend|stranger|youth|creature|companion|kid|guy|chap|visitor|guest|host|hostess|newcomer|speaker|voice|baby)$/;
/** "Mama" and "her mother" are one word as far as calling goes. */
export const KIN_ALIKE: ReadonlyMap<string, string[]> = new Map(['mother mum mom mama mamma mummy mommy ma', 'father dad papa daddy pa', 'grandfather grandpa granddad nonno opa abuelo', 'grandmother grandma granny gran nana nonna oma abuela', 'aunt auntie aunty', 'uncle']
  .flatMap((l) => { const x = l.split(' '); return x.map((k) => [k, x] as [string, string[]]); }));

/** Nouns of voice: "Anna's voice", "his whisper", "her answer". */
export const VOICE_NOUN = set(`voice whisper reply answer response cry shout scream question comment retort murmur mutter tone roar yell remark
exclamation observation inquiry enquiry rejoinder greeting protest verdict suggestion words request demand warning`);

/** "began by saying", "hastened to add": forms that say someone spoke only behind another verb. */
export const SAYING = set(`saying asking replying answering crying exclaiming whispering shouting calling telling adding remarking observing declaring
announcing repeating demanding explaining thinking muttering murmuring addressing continuing`);
export const TO_SAY = set(`say ask reply answer exclaim whisper shout add remark observe declare announce repeat explain protest object inquire enquire suggest
think murmur mutter`);

export const OLD_WORD = set('old elderly aged ancient wizened grey-haired gray-haired white-haired silver-haired grizzled wrinkled');
export const YOUNG_WORD = set('young youthful teenage');
export const CHILD_WORD = set('little small tiny');

const GIVEN_M = `
aaron abel abraham adam adrian aidan alan albert alec alex alexander alfred alistair allan allen alvin amos andre andrew andy angus anthony anton
antonio archibald archie arnold arthur asher augustus austin barnaby barney barry bart basil ben benedict benjamin bernard bert bertram bill billy blake bob
bobby boris brad bradley brandon brendan brent brett brian bruce bruno bryan byron caleb calvin cameron carl carlo carlos cecil cedric charles charlie chester
chris christian christopher clarence clark claude clem clement cliff clifford clint clive clyde cole colin connor conrad cornelius craig curtis cyril
cyrus dale damian damien dan daniel danny darren dave david dean declan dennis derek dermot desmond dexter dick diego dirk dominic don donald doug douglas
drew duncan dustin dwight dylan earl ed eddie edgar edmund eduardo edward edwin eli elias elijah elliot elliott elmer emil emmett enrique eric ernest ernie
ethan eugene evan ezra felix ferdinand fergus finn floyd francis francisco frank frankie franklin franz fred freddie freddy frederick fritz gabriel gareth
gary gavin geoff geoffrey george gerald gerard gilbert giles glen glenn godfrey gordon graham grant greg gregory gus guy hal hank hans harold harry harvey hector henri
henry herbert herman hiram homer horace howard hubert hugh hugo humphrey ian ibrahim igor ike ira irving isaac isaiah ivan ivor jack jackson jacob jacques jake
james jamie jared jason jasper javier jed jeff jeffrey jem jeremiah jeremy jerome jerry jesse jim jimmy joe joel joey john johnny jonah jonas jonathan jordan jorge
jose joseph josh joshua juan julian julio julius justin karl keith ken kenneth kenny kevin kieran kurt kyle lance larry lars laurence lawrence lee len leo leon
leonard leopold leroy leslie lester lewis liam lionel lloyd logan lorenzo louis lucas luigi luis luke luther magnus malcolm manuel marco marcus mario mark
martin marvin mason matt matthew maurice max maxwell melvin merlin michael miguel mick mike miles milo mitchell mohammed montague morgan morris mortimer moses
muhammad murray nathan nathaniel ned neil nelson nicholas nick nigel nikolai noah noel norman oliver ollie omar oscar oswald otis otto owen pablo pat patrick
paul pedro percival percy pete peter phil philip phillip pierre quentin rafael ralph ramon randall randy raymond reg reggie reginald reuben rex ricardo
richard rick ricky robbie robert roberto robin rod roderick rodney roger roland rolf ron ronald ronnie ronny rory ross roy rufus rupert russell ryan sam sammy samuel
sandy saul scott sean sebastian sergei seth seymour shane shaun sid sidney silas simon solomon spencer stan stanley stefan stephen steve steven stewart stuart sven
sylvester ted teddy terence terry theo theodore thomas tim timmy timothy tobias toby todd tom tommy tony travis trevor tristan tyler vernon victor vince
vincent virgil vladimir wallace wally walt walter warren wayne wesley wilbur wilfred will willard william willie willy winston wyatt xavier zach zachary
aarav abdul ahmed ahmad akira ali amir andrei arjun arun ashok dante darius dev dmitri dmitry eamon emeka emile enzo esteban faisal farid felipe giovanni gio
hamid haruto hassan hiro hussein idris jamal joaquin kai karim kenji khalid kofi kwame luca malik marcos mateo matteo mikhail mohamed mustafa nikhil nnamdi
olaf pavel piet raj rajesh ravi reza rohan samir sanjay santiago soren tariq thiago tomas umar viktor vikram wei yusuf zack zane
`;
const GIVEN_F = `
abby abigail ada adela adelaide adele agatha agnes aileen alexandra alexis alice alicia alison alma amanda amber amelia amy ana anastasia andrea angela
angelica anita ann anna annabel anne annette annie antonia april arabella ashley astrid audrey aurora ava barbara beatrice becky bella bernadette bernice bertha beryl
bess bessie beth betsy betty beverly bianca blanche bonnie brenda bridget brigid brooke camilla candace carla carmen carol carole caroline carolyn carrie cassandra catherine cathy
cecilia cecily celeste celia charlotte chloe christina christine cindy claire clara clare clementine colleen constance cora cordelia cornelia crystal cynthia
daisy dana daphne dawn deborah debbie deirdre delia della denise diana diane dinah dolly dolores donna dora doreen doris dorothea dorothy edith edna eileen elaine eleanor
elena elinor elise eliza elizabeth ella ellen ellie eloise elsa elsie elspeth emily emma enid erica erin esme estelle esther ethel eunice eva eve evelyn faith fanny fatima
felicity fern fiona flora florence frances francesca freda freya gail gemma genevieve georgia georgiana georgina geraldine gertrude gina gladys glenda gloria grace greta gretchen
gwen gwendolen hannah harriet hattie hazel heather heidi helen helena henrietta hester hilary hilda holly honor hope ida imogen ingrid irene iris irma isabel isabella isla isobel ivy
jacqueline jade jan jane janet janice jasmine jean jeanette jemima jennifer jenny jess jessica jessie jill jo joan joanna jocelyn josephine josie joy joyce juanita judith judy julia juliana
julie juliet june karen kate katherine kathleen kathryn kathy katie katy kay kim kirsten kitty lana laura lauren lavinia leah lena leonora leticia libby lila lilian lillian lily linda
lisa lizzie lizzy lois lola lora lorna lorraine lottie louisa louise lucia lucille lucinda lucy lydia mabel madeleine madge maggie maisie mandy marcia margaret margery margot maria
marian marianne marie marilyn marina marion marjorie marla marlene martha mary matilda maud maude maura maureen mavis maxine may meg megan melanie melissa mercy meredith mia mildred millicent
millie mimi minnie miranda miriam moira mollie molly mona monica muriel myra myrtle nadia nan nancy naomi natalie natasha nell nellie nettie nicole nina nora noreen norma octavia
olga olive olivia opal ophelia pam pamela pansy patience patricia patsy patty paula pauline pearl peggy penelope penny petra philippa phoebe phyllis polly priscilla prudence rachel ramona rebecca
regina renee rhoda rita roberta rosa rosalie rosalind rosamund rose rosemary rosie roxanne ruby ruth sabrina sadie sally samantha sandra sara sarah selina selma serena sharon sheila shirley sibyl
sonia sophia sophie stella stephanie sue susan susanna susannah susie suzanne sybil sylvia tabitha tamara tanya tara teresa tess tessa thea thelma theresa tina tracy trixie trudy una ursula valerie vanessa
vera verity veronica victoria viola violet virginia vivian vivien wanda wendy wilhelmina willa winifred yolanda yvette yvonne zelda zoe
aaliyah adaeze aditi aisha akua alejandra amara amina ananya anika anya asha aya ayesha bea beatriz camila chiamaka daniela dara deepa esra esperanza farah
fatou gabriela giulia hana imani indira ines jamila kavya keiko khadija lakshmi latifa layla leila lina lupita mariam marta mei meera mina natalia nia
noor ola padma paola parvati pilar posy priya rania rhea saanvi salma samira sana sanaa shanice simone sofia sunita svetlana tamika tatiana thandiwe uma
valentina yara yasmin yuki zadie zahra zainab zara zoya zuri
`;
/** What a first name usually is. Used only to follow a "he" or a "she" about; never as evidence of a character's sex. */
/** Names borne by women and by men: a name, and no hint of more. */
const EITHER = `alex alexis andy ash ashley aubrey avery bailey beverley billie blair bobbie cameron casey charlie chris dana darcy drew ellis evelyn frankie hayden hilary
jackie jamie jess jesse jo jodie jordan jules kelly kerry kim kit lee leigh leslie lindsay logan mackenzie marion max mel morgan nicky noel pat quinn reese riley robbie robin
ronnie rory rowan sam sandy sasha shannon sidney stevie sydney taylor terry toni tracy val vivian`;

/** First names, with the sex they are mostly given to; '' for either. Used to follow "he" and "she", never as proof. */
export const GIVEN: ReadonlyMap<string, 'm' | 'f' | ''> = new Map([
  ...GIVEN_M.trim().split(/\s+/).map((n) => [n, 'm'] as [string, 'm' | 'f' | '']),
  ...GIVEN_F.trim().split(/\s+/).map((n) => [n, 'f'] as [string, 'm' | 'f' | '']),
  ...EITHER.trim().split(/\s+/).map((n) => [n, ''] as [string, 'm' | 'f' | '']),
]);

const NICK_GROUPS = `
alexander alex alec sandy|albert bert al|alfred alf fred|andrew andy drew|anthony tony|archibald archie|arthur art|augustus gus|bartholomew bart|benjamin ben benny|bernard bernie
charles charlie chuck|christopher chris kit|daniel dan danny|david dave davy|donald don|douglas doug|edmund ed ned|edward ed eddie ned ted teddy|edwin ed|ernest ernie|francis frank
franklin frank|frederick fred freddie freddy|geoffrey geoff jeff|gerald gerry jerry|gregory greg|harold harry hal|henry harry hal hank|herbert bert herb|hugh hughie|jacob jake|james jim jimmy jamie jem
jeffrey jeff|jeremiah jerry|john jack johnny jock|jonathan jon|joseph joe joey|joshua josh|kenneth ken kenny|laurence laurie larry|lawrence larry|leonard len lenny leo|lewis lew|louis lou|matthew matt
maximilian max|maxwell max|michael mike mick mickey|nathaniel nat nate|nathan nate|nicholas nick nicky|oliver ollie noll|patrick pat paddy|peter pete|philip phil pip|raymond ray|reginald reg reggie|richard dick rick ricky rich
robert bob bobby rob robbie bert|roderick rod|ronald ron ronnie ronny|rudolph rudy|samuel sam sammy|sidney sid|stanley stan|stephen steve|steven steve|stewart stu|terence terry|theodore ted teddy theo|thomas tom tommy
timothy tim timmy|tobias toby|victor vic|vincent vince|walter walt wally|wilfred wilf|william bill billy will willie willy|zachary zach
abigail abby|agnes aggie|alexandra alex sandra|amelia amy millie|angela angie|ann annie nan nancy|anna annie|anne annie nan nancy|antonia toni|arabella bella|barbara babs barb|beatrice bea trixie|caroline carrie caro
catherine cathy kate katie kitty cath|katherine kate katie kathy kitty kay kit|kitty kit|kathleen kathy kate|charlotte lottie charlie|christina tina chris chrissie|christine chris chrissie tina|constance connie|cynthia cindy|deborah deb debbie
dorothea dora dolly dorothy|dorothy dot dolly dora dottie|edith edie|eleanor ellie nell nellie nora|elizabeth liz lizzy lizzie eliza beth betty bess bessie betsy libby elsie|ellen nell nellie ellie|emily em emmy|emma em emmy
florence flo florrie flossie|frances fanny fran frankie|georgina georgie|gertrude gertie trudy|gwendolen gwen|harriet hattie harry|helen nell nellie|helena lena nell|henrietta hetty etta|isabel bel bella izzy|isabella bella izzy bell
jacqueline jackie|jane janie jenny|janet jan|jennifer jen jenny|jessica jess jessie|joanna jo|josephine jo josie|judith judy jude|juliet jules julie|laura laurie|leonora nora|lillian lil lily|louisa lou|louise lou|lucille lucy|lucinda lucy cindy
madeleine maddie maddy|margaret maggie meg peggy madge greta daisy margie|maria mia|martha marty patty mattie|mary molly polly mamie minnie may|matilda tilly tillie mattie|mildred millie milly|millicent millie milly|minerva minnie|miriam mim|nancy nan
natalie nat|pamela pam|patricia pat patsy patty tricia trish|penelope penny|philippa pippa|priscilla cilla|rebecca becky becca|roberta bobbie|rosalind ros rosie|rosamund ros|rosemary rosie rose|samantha sam|sarah sally sadie|sophia sophie|stephanie steph
susan sue susie suzy|susannah sue susie|teresa tess terry tessa|theresa tess terry tessa|valerie val|veronica ronnie|victoria vicky tori|virginia ginny|wilhelmina mina minnie willa|winifred winnie freda|zoey zoe`;
/** Short names, each way round: may one of these stand for the other? */
const NICK = new Map<string, Set<string>>();
for (const g of NICK_GROUPS.trim().split(/[|\n]+/)) {
  const [full, ...short] = g.trim().split(/\s+/) as [string, ...string[]];
  for (const n of short) {
    if (!NICK.has(n)) NICK.set(n, new Set());
    NICK.get(n)!.add(full);
  }
}
export const shortFor = (nick: string, full: string): boolean => NICK.get(nick)?.has(full) ?? false;

/** Capitalised words that are no one's name. */
export const NOT_NAME = set(`
i i'm i've i'll i'd a an the and but or nor so yet if then when while where why who whom whose what which how that this these those there here he she it we you
they him her his its our your their them us my mine yours hers ours theirs me not no yes oh ah aye nay well now never ever always once twice again still
just only even perhaps maybe please thank thanks goodbye good-bye good hello hallo hullo hey hi hush alas hurrah hooray bravo damn hell god gods lord heaven heavens christ jesus providence
fate nature death love time to of in on at by for from with without within into onto upon under over above below behind before after between beyond among
across against along around through throughout toward towards until till since during about as because although though unless whether whatever whenever wherever
whoever however therefore thus hence indeed besides moreover meanwhile afterwards afterward suddenly finally later soon presently slowly quickly quietly
is are was were be been being am do does did done have has had can could may might must shall should will would let let's don't doesn't didn't isn't aren't wasn't
weren't won't wouldn't can't couldn't shouldn't haven't hasn't hadn't it's that's there's here's what's who's he's she's we're you're they're we'll you'll
one two three four five six seven eight nine ten first second third last next another other others each every either neither both all some any many much
more most few less least several such same own nothing something anything everything nobody somebody anybody everybody someone anyone everyone none
monday tuesday wednesday thursday friday saturday sunday january february march april june july august september october november december
christmas easter spring summer autumn winter morning evening night today tomorrow yesterday tonight to-day to-morrow to-night
english french german italian spanish russian american british european indian chinese japanese irish scottish scotch welsh dutch greek roman latin turkish
christian catholic protestant jewish muslim mohammedan hindu buddhist englishman englishmen frenchman frenchmen irishman scotsman american americans
chapter book part section volume prologue epilogue contents mr mrs ms miss sir madam ma'am dear poor old young little come go get give take look see listen wait
stop tell say said ask asked think know want need make keep put stand sit leave stay turn run walk mind really quite very too also else sure right wrong
true certainly surely exactly precisely absolutely nonsense rubbish great nice fine bad sorry excuse pardon forgive beg pray suppose imagine fancy
north south east west northern southern eastern western street road avenue lane square park house hall church hotel station hospital school university college
bible internet earth sun moon world state states government parliament congress army navy police court bank company club society
having being seeing looking turning taking making coming going standing sitting walking holding feeling knowing thinking hearing leaving
half full high low long short far near back down up out off away home inside outside upstairs downstairs ahead together alone
people men women children nor lest whereas despite except instead rather almost nearly hardly scarcely barely simply merely clearly obviously apparently evidently
fortunately unfortunately luckily sadly happily honestly frankly truly seriously actually anyway anyhow otherwise somehow somewhere nowhere everywhere anywhere
ladies gentlemen gentleman lady ok okay yeah yep nope um uh er hm hmm mm ha ho wow gosh gee ugh ouch bah pooh-pooh amen tis 'tis twas ye thou thee thy
rain snow wind thunder lightning silence darkness light smoke fire water dust fog mist dawn dusk midnight noon
`);

export const PLACE_TAIL = set(`street road avenue lane square park house hall church hotel station hospital school university college bank bridge river lake sea ocean mountain
mountains hill hills valley island islands bay beach forest wood woods garden gardens abbey castle palace farm inn tavern cafe café restaurant theatre theater museum library
town city village county shire court place terrace row crescent wharf pier port harbour harbor airport club office building tower gate company society institute academy
grange manor lodge cottage priory cathedral chapel market green common heath moor desert falls creek canyon ranch county state`);

export const PREP = set(`to of in on at by for from with without within into onto upon under over above below behind before after between beyond among across against along around
through throughout toward towards about near beside besides past off down up out like than as round amid amongst inside outside opposite`);

/** Words after a name that say the name is no subject. */
export const LINKER = set('and or nor but as than who whom whose which that');
