# Interface strings waiting for V's sign-off

**Sections 1 to 13 and 25 to 35 are not approved.** Every translation in them is a draft written by Claude (in section 32, 107 keys' drafts were written by Gemini instead; the section says which): it is not approved, has not been reviewed by a
native speaker, and has not been signed off. V signs off every UI translation personally; until he does, each draft stays on this list.
Sections 14 to 24 are signed off: see "Signed off" below. Sections 25 to 35 are not: V's sign-off covers 14 to 24 only. English text is the source; it is the only column that is final wording.

## Signed off

| Sections | Date | What V gave |
|---|---|---|
| 14 to 18 | 2026-11-30 | "a blanket sign-off of the pending strings, sections 14–18 (not a per-string read)" |
| 19 to 24 | 2026-12-01 | answered "Yes" to signing off sections 19–24 |

This is **blanket sign-off by V, not a per-string read**. It was not recorded here when it was given; it was recorded on 2026-12-01.
The drafts in these sections were written by Claude and no native speaker reviewed them. Each signed-off section's heading says so, and its drafts
stay below as written. The sign-off covers the keys listed in those sections; it does not make a claim about any single string's wording.

**Still open (not covered by the sign-off):** section 20 lists 7 changed `TRIM_SIZES` notes that are English-only (no key, no translation in any
language). Whether to translate them is V's decision, still pending. They stay English-only.

Last updated 2026-12-02 (the Workshop's way back: Remove from a chapter, Restore a previous title, 20 keys, section 35; the two lines above now say 25 to 35). Before that: 2026-12-02 (Fine-tune: the chapter title's size and spacing, 10 keys, section 34; the two lines above now say 25 to 34). Before that: 2026-12-02 (the indent ruler's Undo toast, 1 key, section 33; the two lines above now say 25 to 33). Before that: 2026-12-02 (the Workshop, 183 keys, section 32, renumbered from 30 when it merged after main's sections 30 (a frontispiece's type has a name) and 31 ("Remove from every chapter"): 107 with Gemini's drafts, 76 with Claude's; Gemini's Portuguese is Brazilian and needs a European rewrite; the two lines above now say 25 to 32). Before that: 2026-12-01 ("Remove from every chapter", 15 keys, section 31; the two lines above now say 25 to 31). Before that: 2026-12-01 (a frontispiece's type has a name, 1 key, section 30; the two lines above now say 25 to 30, as section 29 is UNSIGNED too). Before that: 2026-12-01 (chapter backdrops on Kindle: 3 new keys, 1 changed key and 1 English-only line, section 28, numbered after section 27 when it merged). Before that: 2026-12-01 (Copy report and Download report, 23 keys, section 27, numbered after section 26 when it merged). Before that: 2026-12-01 (the print preflight's clean line, 1 key, section 26, numbered after section 25 when it merged). Before that: 2026-12-01 (a blank or placeholder title is flagged, 8 keys, section 25). Before that: 2026-12-01 (V's blanket sign-off of sections 14 to 24 recorded: 11-30 for 14 to 18, 12-01 for 19 to 24; the 7 English-only trim notes in section 20 stay open). Before that: 2026-12-01 (KDP follow-up: the body-style line and a Contents page at the end, 2 keys, section 24). Before that: 2026-11-30 (Store-ready? for eBooks: Amazon KDP, 192 keys, section 23, numbered after main’s sections 20 to 22 when they merged; bringing a book to the desk, 16 keys, section 22, numbered after main’s sections 20 (KDP’s custom paperback trims) and 21 (the print wrap’s paper menu) when they merged; the print wrap’s paper menu, KDP’s spine factors: 2 new keys and 2 changed numbers, section 21, numbered after main’s section 20; KDP's custom paperback trims, 3 new keys, section 20, numbered after main's sections 18 (the indent ruler) and 19 (EPUBCheck) when both merged; the EPUBCheck fail line names its version, 1 key, section 19, numbered after sections 14-18, which are taken or claimed elsewhere; the indent ruler, 5 keys, section 18, numbered after main's sections 14 to 17; its keys are indentRuler.*, apart from the page rulers' ruler.*). Before that: 2026-11-30 (your own trim size and the page rulers, 19 keys, section 17, numbered after Agora 0B's sections 14 and 15 and the import overlay's section 16 when they merged). Before that: 2026-11-30 (the import's overlay, 13 keys, section 16, numbered after Agora 0B's sections 14 and 15 when both merged). Before that: 2026-11-29 (Agora Part 0B: opening a device book stored by an older build, section 14, and part of the book not arrived in this tab, section 15, numbered after main's sections 11–13 when both merged; the keys in "See the whole book first": section 12, 3 keys; an imported advance review copy: section 11, 3 keys; Across both pages: section 10, numbered after ARC's sections 8 and 9 when both merged; the ARC final fix wave: new and changed drafts in sections 8 and 9, listed at the top of each; ARC reader pages and reader emails: section 9; the ARC panel: section 8; Hindi and Marathi: section 7, with the 14 keys main added since 340cb22; the keystroke rescue's two strings: section 6). Before that: 2026-11-24 ("Use on every chapter": section 5; Poem Mode: section 4; the export screen: section 3, the proof's link words); 2026-11-12 (studio 2.0 cutover, task 6).

## 1. The 22 `next.*` keys (new in this task)

These 22 keys were English placeholders in all 12 other languages while they lived in `studio/src/i18n/next-strings.ts`
(5 from step 4 part C, 17 from per-user themes). Task 6 moved the English verbatim into `client/index.html` `UI_STRINGS`
(the `BEUK:next-strings` block, one `Object.assign` per language) and wrote a first draft for each of the 12 languages.
The overlay file is gone. The generated packs (`npm run extract`) now carry them.

How the drafts were made:

- Placeholders (`{n}`, `{chapter}`, `{name}`) are kept byte for byte; a test checks it for every language.
- Plurals: 1.0's rule for a `{n}` call is "the key's `Plural` twin when n is not 1". `next.textWarning` is the only key with
  a count; its twin is `next.textWarningPlural`. Polish, Russian and Arabic have more than two plural forms, and a
  `Plural` twin is one string, so their twins are worded with the count after a colon, which fits every count. Turkish,
  Japanese and Chinese do not pluralise after a number, so their two strings match.
- Words follow the neighbouring 1.0 strings in each language (theme, book, snapshot, device, account, tab, "Theme Creator",
  sign in) and each language's address form there (for example *tu* in Spanish and Italian, *vous* in French, *Sie* in German,
  *u* in Dutch). Quote marks follow each language's 1.0 strings.
- Arabic is right-to-left; the placeholders sit inside the Arabic text unchanged.
- `next.themes.deviceSuffix` is appended to a theme's name, and `next.themes.conflict` quotes the same words, so the two
  must change together (a test checks that the conflict text contains the trimmed suffix).

Points worth a look when you read them:

- **de** keeps `behalten` for the action ("Für alle Bücher behalten") and `gespeichert` for the state; 1.0 has no earlier word for "keep a theme".
- **es / pt / fr / it / nl / pl / ru / tr** each picked one verb for "keep" (guardar, guardar, garder, conservare, bewaren, zachować, сохранить, saklamak) and use it in every key. If you prefer another verb, it appears in about eight keys per language.
- **pt** follows the pt-PT words the 1.0 pack already uses (separador, instantâneo, "entrar").
- **ar** `next.markRefused` says the asterisks ("نجماته") would be read back as something else.

### `next.textWarning`

- **en** (source): {n} broken character in “{chapter}” could not be kept and became �.
- **es** Español: `{n} carácter dañado en «{chapter}» no pudo conservarse y se convirtió en �.`
- **fr** Français: `{n} caractère illisible dans « {chapter} » n’a pas pu être conservé et est devenu �.`
- **de** Deutsch: `{n} beschädigtes Zeichen in „{chapter}“ konnte nicht erhalten werden und wurde zu �.`
- **it** Italiano: `{n} carattere danneggiato in «{chapter}» non ha potuto essere conservato ed è diventato �.`
- **pt** Português: `{n} carácter danificado em «{chapter}» não pôde ser mantido e passou a �.`
- **nl** Nederlands: `{n} beschadigd teken in „{chapter}” kon niet worden behouden en werd �.`
- **pl** Polski: `{n} uszkodzony znak w „{chapter}” nie mógł zostać zachowany i zamienił się w �.`
- **ru** Русский: `{n} повреждённый символ в «{chapter}» не удалось сохранить, и он превратился в �.`
- **tr** Türkçe: `“{chapter}” içindeki {n} bozuk karakter korunamadı ve � oldu.`
- **ar** العربية: `{n} حرف تالف في «{chapter}» تعذّر حفظه وصار �.`
- **ja** 日本語: `「{chapter}」の壊れた文字 {n} 個を保持できず、� になりました。`
- **zh-Hans** 简体中文: `“{chapter}”中有 {n} 个损坏的字符无法保留，已变成 �。`
- **hi** हिन्दी: `“{chapter}” में {n} टूटा हुआ अक्षर रखा नहीं जा सका और � बन गया।`
- **mr** मराठी: `“{chapter}” मधील {n} बिघडलेले अक्षर ठेवता आले नाही आणि ते � झाले.`

### `next.textWarningPlural`

- **en** (source): {n} broken characters in “{chapter}” could not be kept and became �.
- **es** Español: `{n} caracteres dañados en «{chapter}» no pudieron conservarse y se convirtieron en �.`
- **fr** Français: `{n} caractères illisibles dans « {chapter} » n’ont pas pu être conservés et sont devenus �.`
- **de** Deutsch: `{n} beschädigte Zeichen in „{chapter}“ konnten nicht erhalten werden und wurden zu �.`
- **it** Italiano: `{n} caratteri danneggiati in «{chapter}» non hanno potuto essere conservati e sono diventati �.`
- **pt** Português: `{n} caracteres danificados em «{chapter}» não puderam ser mantidos e passaram a �.`
- **nl** Nederlands: `{n} beschadigde tekens in „{chapter}” konden niet worden behouden en werden �.`
- **pl** Polski: `W „{chapter}” nie dało się zachować uszkodzonych znaków, które zamieniły się w �: {n}.`
- **ru** Русский: `Повреждённых символов в «{chapter}», которые не удалось сохранить и которые превратились в �: {n}.`
- **tr** Türkçe: `“{chapter}” içindeki {n} bozuk karakter korunamadı ve � oldu.`
- **ar** العربية: `عدد الأحرف التالفة في «{chapter}» التي تعذّر حفظها وصارت �: {n}.`
- **ja** 日本語: `「{chapter}」の壊れた文字 {n} 個を保持できず、� になりました。`
- **zh-Hans** 简体中文: `“{chapter}”中有 {n} 个损坏的字符无法保留，已变成 �。`
- **hi** हिन्दी: `“{chapter}” में {n} टूटे हुए अक्षर रखे नहीं जा सके और � बन गए।`
- **mr** मराठी: `“{chapter}” मधील {n} बिघडलेली अक्षरे ठेवता आली नाहीत आणि ती � झाली.`

### `next.markRefused`

- **en** (source): That can’t be italic or bold here — its asterisks would read back as something else.
- **es** Español: `Aquí no puede ir en cursiva ni en negrita — sus asteriscos se leerían de vuelta como otra cosa.`
- **fr** Français: `Cela ne peut pas être en italique ni en gras ici — ses astérisques seraient relus comme autre chose.`
- **de** Deutsch: `Hier kann das nicht kursiv oder fett sein — seine Sternchen würden beim Zurücklesen etwas anderes ergeben.`
- **it** Italiano: `Qui non può essere in corsivo né in grassetto — i suoi asterischi verrebbero riletti come qualcos’altro.`
- **pt** Português: `Aqui isto não pode ficar em itálico nem em negrito — os seus asteriscos seriam lidos de volta como outra coisa.`
- **nl** Nederlands: `Dat kan hier niet cursief of vet zijn — de sterretjes ervan zouden als iets anders worden teruggelezen.`
- **pl** Polski: `Tutaj nie może to być kursywą ani pogrubieniem — jego gwiazdki zostałyby odczytane jako coś innego.`
- **ru** Русский: `Здесь это не может быть курсивом или полужирным — его звёздочки прочитались бы как что-то другое.`
- **tr** Türkçe: `Burada italik ya da kalın olamaz — yıldızları geri okunurken başka bir şey olarak anlaşılırdı.`
- **ar** العربية: `لا يمكن أن يكون هذا مائلًا أو عريضًا هنا — فنجماته ستُقرأ لاحقًا على أنها شيء آخر.`
- **ja** 日本語: `ここでは斜体や太字にできません — アスタリスクが読み戻されたときに別の意味になってしまいます。`
- **zh-Hans** 简体中文: `这里不能设为斜体或粗体 — 它的星号读回时会变成别的意思。`
- **hi** हिन्दी: `यहाँ इसे इटैलिक या बोल्ड नहीं किया जा सकता — इसके स्टार (*) चिह्न दोबारा पढ़े जाने पर कुछ और बन जाएँगे।`
- **mr** मराठी: `इथे ते इटॅलिक किंवा ठळक करता येत नाही — त्याच्या * चिन्हांचा अर्थ पुन्हा वाचताना वेगळाच लागेल.`

### `next.snapshotGone`

- **en** (source): That snapshot is no longer here — the book was replaced or the snapshot removed. Nothing was changed.
- **es** Español: `Esa instantánea ya no está aquí — el libro se reemplazó o se quitó la instantánea. No se cambió nada.`
- **fr** Français: `Cet instantané n’est plus là — le livre a été remplacé ou l’instantané supprimé. Rien n’a été modifié.`
- **de** Deutsch: `Dieser Schnappschuss ist nicht mehr da — das Buch wurde ersetzt oder der Schnappschuss entfernt. Es wurde nichts geändert.`
- **it** Italiano: `Quell’istantanea non c’è più — il libro è stato sostituito o l’istantanea rimossa. Non è stato cambiato nulla.`
- **pt** Português: `Esse instantâneo já não está aqui — o livro foi substituído ou o instantâneo removido. Nada foi alterado.`
- **nl** Nederlands: `Die momentopname is er niet meer — het boek is vervangen of de momentopname is verwijderd. Er is niets gewijzigd.`
- **pl** Polski: `Tej migawki już tu nie ma — książkę zastąpiono albo migawkę usunięto. Nic nie zostało zmienione.`
- **ru** Русский: `Этого снимка здесь больше нет — книгу заменили или снимок удалили. Ничего не изменено.`
- **tr** Türkçe: `Bu anlık görüntü artık burada değil — kitap değiştirilmiş ya da anlık görüntü kaldırılmış. Hiçbir şey değiştirilmedi.`
- **ar** العربية: `هذه اللقطة لم تعد هنا — استُبدل الكتاب أو أُزيلت اللقطة. لم يتغيّر شيء.`
- **ja** 日本語: `そのスナップショットはもうありません — 本が置き換えられたか、スナップショットが削除されました。何も変更していません。`
- **zh-Hans** 简体中文: `这份快照已不在 — 书已被替换，或快照已被移除。什么都没有更改。`
- **hi** हिन्दी: `वह स्नैपशॉट अब यहाँ नहीं है — किताब बदल दी गई या स्नैपशॉट हटा दिया गया। कुछ नहीं बदला गया।`
- **mr** मराठी: `तो स्नॅपशॉट आता इथे नाही — पुस्तक बदलले गेले किंवा स्नॅपशॉट काढून टाकला. काहीही बदलले नाही.`

### `next.bookReplaced`

- **en** (source): The book was replaced in another tab while this one was asking. Nothing was changed.
- **es** Español: `El libro se reemplazó en otra pestaña mientras esta preguntaba. No se cambió nada.`
- **fr** Français: `Le livre a été remplacé dans un autre onglet pendant que celui-ci vous posait la question. Rien n’a été modifié.`
- **de** Deutsch: `Das Buch wurde in einem anderen Tab ersetzt, während dieser nachfragte. Es wurde nichts geändert.`
- **it** Italiano: `Il libro è stato sostituito in un’altra scheda mentre questa stava chiedendo. Non è stato cambiato nulla.`
- **pt** Português: `O livro foi substituído noutro separador enquanto este perguntava. Nada foi alterado.`
- **nl** Nederlands: `Het boek is vervangen in een ander tabblad terwijl dit tabblad iets vroeg. Er is niets gewijzigd.`
- **pl** Polski: `Książkę zastąpiono w innej karcie, gdy ta o coś pytała. Nic nie zostało zmienione.`
- **ru** Русский: `Книгу заменили в другой вкладке, пока эта задавала вопрос. Ничего не изменено.`
- **tr** Türkçe: `Bu sekme soru sorarken kitap başka bir sekmede değiştirildi. Hiçbir şey değiştirilmedi.`
- **ar** العربية: `استُبدل الكتاب في علامة تبويب أخرى بينما كانت هذه تسأل. لم يتغيّر شيء.`
- **ja** 日本語: `このタブが確認している間に、別のタブで本が置き換えられました。何も変更していません。`
- **zh-Hans** 简体中文: `在这个标签页询问期间，书已在另一个标签页中被替换。什么都没有更改。`
- **hi** हिन्दी: `जब यह टैब पूछ रहा था, तभी दूसरे टैब में किताब बदल दी गई। कुछ नहीं बदला गया।`
- **mr** मराठी: `हा टॅब विचारत असतानाच दुसऱ्या टॅबमध्ये पुस्तक बदलले गेले. काहीही बदलले नाही.`

### `next.themes.everyH`

- **en** (source): Themes for every book
- **es** Español: `Temas para todos los libros`
- **fr** Français: `Thèmes pour tous les livres`
- **de** Deutsch: `Themen für alle Bücher`
- **it** Italiano: `Temi per ogni libro`
- **pt** Português: `Temas para todos os livros`
- **nl** Nederlands: `Thema's voor elk boek`
- **pl** Polski: `Motywy dla każdej książki`
- **ru** Русский: `Темы для каждой книги`
- **tr** Türkçe: `Her kitap için temalar`
- **ar** العربية: `سمات لكل كتاب`
- **ja** 日本語: `すべての本で使うテーマ`
- **zh-Hans** 简体中文: `适用于每本书的主题`
- **hi** हिन्दी: `हर किताब के लिए थीम`
- **mr** मराठी: `प्रत्येक पुस्तकासाठी थीम`

### `next.themes.everySub`

- **en** (source): Themes you keep for yourself, apart from any one book. One click copies a theme — with its fonts and flourishes — into this book and applies it. Removing one here never changes a book.
- **es** Español: `Temas que guardas para ti, aparte de cualquier libro. Un clic copia un tema — con sus fuentes y adornos — en este libro y lo aplica. Quitar uno aquí nunca cambia un libro.`
- **fr** Français: `Des thèmes que vous gardez pour vous, en dehors de tout livre. Un clic copie un thème — avec ses polices et ses fioritures — dans ce livre et l’applique. En retirer un ici ne modifie jamais un livre.`
- **de** Deutsch: `Themen, die Sie für sich behalten, unabhängig von einem einzelnen Buch. Ein Klick kopiert ein Thema — mit seinen Schriften und Verzierungen — in dieses Buch und wendet es an. Ein Thema hier zu entfernen ändert nie ein Buch.`
- **it** Italiano: `Temi che tieni per te, separati da qualsiasi libro. Un clic copia un tema — con i suoi caratteri e i suoi fregi — in questo libro e lo applica. Rimuoverne uno qui non cambia mai un libro.`
- **pt** Português: `Temas que guarda para si, à parte de qualquer livro. Um clique copia um tema — com as suas fontes e ornamentos — para este livro e aplica-o. Remover um aqui nunca altera um livro.`
- **nl** Nederlands: `Thema's die u voor uzelf bewaart, los van één boek. Eén klik kopieert een thema — met zijn lettertypen en sierwerk — naar dit boek en past het toe. Een thema hier verwijderen wijzigt nooit een boek.`
- **pl** Polski: `Motywy, które zachowujesz dla siebie, niezależnie od jakiejkolwiek książki. Jedno kliknięcie kopiuje motyw — z jego czcionkami i zdobieniami — do tej książki i go stosuje. Usunięcie motywu tutaj nigdy nie zmienia żadnej książki.`
- **ru** Русский: `Темы, которые вы храните для себя, отдельно от любой книги. Один щелчок копирует тему — вместе с её шрифтами и украшениями — в эту книгу и применяет её. Удаление темы здесь никогда не меняет книгу.`
- **tr** Türkçe: `Herhangi bir kitaptan bağımsız olarak kendinize sakladığınız temalar. Tek tıklama bir temayı — yazı tipleri ve süsleriyle birlikte — bu kitaba kopyalar ve uygular. Burada bir temayı kaldırmak hiçbir kitabı değiştirmez.`
- **ar** العربية: `سمات تحتفظ بها لنفسك، بمعزل عن أي كتاب. نقرة واحدة تنسخ سمة — بخطوطها وزخارفها — إلى هذا الكتاب وتطبّقها. إزالة سمة من هنا لا تغيّر أي كتاب أبدًا.`
- **ja** 日本語: `特定の本とは別に、自分用に取っておくテーマです。ワンクリックでテーマを — フォントや飾りごと — この本にコピーして適用します。ここで削除しても、本は一切変更されません。`
- **zh-Hans** 简体中文: `你为自己留存的主题，独立于任何一本书。单击即可把主题——连同字体和装饰——复制到这本书并应用。在这里移除主题不会更改任何书。`
- **hi** हिन्दी: `वे थीम जो आप अपने लिए रखते हैं, किसी एक किताब से अलग। एक क्लिक से थीम — उसके फ़ॉन्ट और सजावटी चिह्नों के साथ — इस किताब में कॉपी होकर लागू हो जाती है। यहाँ से किसी थीम को हटाने पर कोई किताब कभी नहीं बदलती।`
- **mr** मराठी: `कोणत्याही एका पुस्तकापासून वेगळ्या, तुम्ही स्वतःसाठी ठेवलेल्या थीम. एका क्लिकने थीम — तिच्या फॉन्ट आणि नक्षींसह — या पुस्तकात कॉपी होऊन लागू होते. इथून थीम काढली तरी कोणतेही पुस्तक बदलत नाही.`

### `next.themes.account`

- **en** (source): Kept with your account: they follow you to every device you sign in on.
- **es** Español: `Guardados en tu cuenta: te siguen a todos los dispositivos donde inicies sesión.`
- **fr** Français: `Gardés avec votre compte : ils vous suivent sur tous les appareils où vous vous connectez.`
- **de** Deutsch: `Mit Ihrem Konto gespeichert: Die Themen folgen Ihnen auf jedes Gerät, auf dem Sie sich anmelden.`
- **it** Italiano: `Conservati con il tuo account: ti seguono su ogni dispositivo da cui accedi.`
- **pt** Português: `Guardados na sua conta: seguem-no para todos os dispositivos em que entrar.`
- **nl** Nederlands: `Bewaard bij uw account: ze volgen u naar elk apparaat waarop u inlogt.`
- **pl** Polski: `Zachowane na twoim koncie: podążają za tobą na każde urządzenie, na którym się zalogujesz.`
- **ru** Русский: `Хранятся в вашем аккаунте: они следуют за вами на каждое устройство, где вы входите.`
- **tr** Türkçe: `Hesabınızla saklanır: giriş yaptığınız her cihazda sizi izler.`
- **ar** العربية: `محفوظة مع حسابك: تتبعك إلى كل جهاز تسجّل الدخول عليه.`
- **ja** 日本語: `アカウントに保存されます。サインインしたどのデバイスにも付いてきます。`
- **zh-Hans** 简体中文: `保存在你的账户中：会跟随你到登录的每台设备。`
- **hi** हिन्दी: `आपके अकाउंट के साथ रखी गई: आप जिस भी डिवाइस पर साइन इन करें, ये वहाँ आपके साथ रहती हैं।`
- **mr** मराठी: `तुमच्या अकाउंटसोबत ठेवल्या आहेत: तुम्ही ज्या डिव्हाइसवर साइन इन कराल तिथे त्या तुमच्यासोबत येतात.`

### `next.themes.deviceOnly`

- **en** (source): Kept on this device only. Sign in and they follow you to every device.
- **es** Español: `Guardados solo en este dispositivo. Inicia sesión y te seguirán a todos los dispositivos.`
- **fr** Français: `Gardés sur cet appareil uniquement. Connectez-vous et ils vous suivent sur tous vos appareils.`
- **de** Deutsch: `Nur auf diesem Gerät gespeichert. Melden Sie sich an, und die Themen folgen Ihnen auf jedes Gerät.`
- **it** Italiano: `Conservati solo su questo dispositivo. Accedi e ti seguiranno su ogni dispositivo.`
- **pt** Português: `Guardados só neste dispositivo. Entre e eles seguem-no para todos os dispositivos.`
- **nl** Nederlands: `Alleen op dit apparaat bewaard. Log in en ze volgen u naar elk apparaat.`
- **pl** Polski: `Zachowane tylko na tym urządzeniu. Zaloguj się, a będą podążać za tobą na każde urządzenie.`
- **ru** Русский: `Хранятся только на этом устройстве. Войдите, и они последуют за вами на каждое устройство.`
- **tr** Türkçe: `Yalnızca bu cihazda saklanır. Giriş yapın, her cihazda sizi izlesin.`
- **ar** العربية: `محفوظة على هذا الجهاز فقط. سجّل الدخول وستتبعك إلى كل جهاز.`
- **ja** 日本語: `このデバイスにのみ保存されます。サインインすれば、どのデバイスにも付いてきます。`
- **zh-Hans** 简体中文: `仅保存在这台设备上。登录后，它们会跟随你到每台设备。`
- **hi** हिन्दी: `सिर्फ़ इसी डिवाइस पर रखी गई। साइन इन करें, तो ये हर डिवाइस पर आपके साथ रहेंगी।`
- **mr** मराठी: `फक्त या डिव्हाइसवर ठेवल्या आहेत. साइन इन करा, म्हणजे त्या प्रत्येक डिव्हाइसवर तुमच्यासोबत येतील.`

### `next.themes.empty`

- **en** (source): Nothing kept for every book yet. Use “Keep for every book” on one of this book’s themes, or in the Theme Creator.
- **es** Español: `Aún no hay nada guardado para todos los libros. Usa «Guardar para todos los libros» en uno de los temas de este libro, o en el Creador de temas.`
- **fr** Français: `Rien de gardé pour tous les livres pour l’instant. Utilisez « Garder pour tous les livres » sur l’un des thèmes de ce livre, ou dans le Créateur de thèmes.`
- **de** Deutsch: `Noch nichts für alle Bücher behalten. Nutzen Sie „Für alle Bücher behalten“ bei einem der Themen dieses Buches oder im Themen-Gestalter.`
- **it** Italiano: `Nessun tema ancora conservato per ogni libro. Usa «Conserva per ogni libro» su uno dei temi di questo libro, oppure nel Creatore di temi.`
- **pt** Português: `Ainda não há nada guardado para todos os livros. Use «Guardar para todos os livros» num dos temas deste livro, ou no Criador de temas.`
- **nl** Nederlands: `Nog niets bewaard voor elk boek. Gebruik „Bewaar voor elk boek” bij een van de thema's van dit boek, of in de Themamaker.`
- **pl** Polski: `Nic jeszcze nie zachowano dla każdej książki. Użyj „Zachowaj dla każdej książki” przy jednym z motywów tej książki albo w Kreatorze motywów.`
- **ru** Русский: `Для каждой книги пока ничего не сохранено. Нажмите «Сохранить для каждой книги» у одной из тем этой книги или в Конструкторе тем.`
- **tr** Türkçe: `Henüz her kitap için saklanan bir şey yok. Bu kitabın temalarından birinde ya da Tema Oluşturucu’da “Her kitap için sakla”yı kullanın.`
- **ar** العربية: `لا شيء محفوظًا لكل كتاب بعد. استخدم «احتفظ بها لكل كتاب» على إحدى سمات هذا الكتاب، أو في منشئ السمات.`
- **ja** 日本語: `すべての本用に保存したテーマはまだありません。この本のテーマの「すべての本用に保存」か、テーマクリエイターを使ってください。`
- **zh-Hans** 简体中文: `还没有为每本书保留的主题。请在本书的某个主题上使用“为每本书保留”，或在主题创建器中使用。`
- **hi** हिन्दी: `अभी तक हर किताब के लिए कुछ नहीं रखा गया। इस किताब की किसी थीम पर, या थीम क्रिएटर में, “हर किताब के लिए रखें” इस्तेमाल करें।`
- **mr** मराठी: `प्रत्येक पुस्तकासाठी अजून काहीही ठेवलेले नाही. या पुस्तकाच्या एखाद्या थीमवर, किंवा “थीम क्रिएटर” मध्ये, “प्रत्येक पुस्तकासाठी ठेवा” वापरा.`

### `next.themes.keep`

- **en** (source): Keep for every book
- **es** Español: `Guardar para todos los libros`
- **fr** Français: `Garder pour tous les livres`
- **de** Deutsch: `Für alle Bücher behalten`
- **it** Italiano: `Conserva per ogni libro`
- **pt** Português: `Guardar para todos os livros`
- **nl** Nederlands: `Bewaar voor elk boek`
- **pl** Polski: `Zachowaj dla każdej książki`
- **ru** Русский: `Сохранить для каждой книги`
- **tr** Türkçe: `Her kitap için sakla`
- **ar** العربية: `احتفظ بها لكل كتاب`
- **ja** 日本語: `すべての本用に保存`
- **zh-Hans** 简体中文: `为每本书保留`
- **hi** हिन्दी: `हर किताब के लिए रखें`
- **mr** मराठी: `प्रत्येक पुस्तकासाठी ठेवा`

### `next.themes.kept`

- **en** (source): “{name}” is kept for every book
- **es** Español: `«{name}» está guardado para todos los libros`
- **fr** Français: `« {name} » est gardé pour tous les livres`
- **de** Deutsch: `Thema „{name}“ wird für alle Bücher behalten`
- **it** Italiano: `«{name}» è conservato per ogni libro`
- **pt** Português: `«{name}» está guardado para todos os livros`
- **nl** Nederlands: `„{name}” is bewaard voor elk boek`
- **pl** Polski: `Motyw „{name}” jest zachowany dla każdej książki`
- **ru** Русский: `Тема «{name}» сохранена для каждой книги`
- **tr** Türkçe: `“{name}” her kitap için saklandı`
- **ar** العربية: `السمة «{name}» محفوظة لكل كتاب`
- **ja** 日本語: `「{name}」をすべての本用に保存しました`
- **zh-Hans** 简体中文: `“{name}”已为每本书保留`
- **hi** हिन्दी: `“{name}” हर किताब के लिए रख ली गई है`
- **mr** मराठी: `“{name}” प्रत्येक पुस्तकासाठी ठेवली आहे`

### `next.themes.removed`

- **en** (source): “{name}” is no longer kept for every book — no book was changed
- **es** Español: `«{name}» ya no está guardado para todos los libros — no se cambió ningún libro`
- **fr** Français: `« {name} » n’est plus gardé pour tous les livres — aucun livre n’a été modifié`
- **de** Deutsch: `Thema „{name}“ wird nicht mehr für alle Bücher behalten — kein Buch wurde geändert`
- **it** Italiano: `«{name}» non è più conservato per ogni libro — nessun libro è stato cambiato`
- **pt** Português: `«{name}» já não está guardado para todos os livros — nenhum livro foi alterado`
- **nl** Nederlands: `„{name}” is niet langer bewaard voor elk boek — er is geen boek gewijzigd`
- **pl** Polski: `Motyw „{name}” nie jest już zachowany dla każdej książki — żadna książka nie została zmieniona`
- **ru** Русский: `Тема «{name}» больше не сохранена для каждой книги — ни одна книга не изменена`
- **tr** Türkçe: `“{name}” artık her kitap için saklanmıyor — hiçbir kitap değiştirilmedi`
- **ar** العربية: `السمة «{name}» لم تعد محفوظة لكل كتاب — لم يتغيّر أي كتاب`
- **ja** 日本語: `「{name}」はすべての本用の保存から外れました — どの本も変更されていません`
- **zh-Hans** 简体中文: `“{name}”不再为每本书保留 — 没有更改任何书`
- **hi** हिन्दी: `“{name}” अब हर किताब के लिए नहीं रखी गई — कोई किताब नहीं बदली गई`
- **mr** मराठी: `“{name}” आता प्रत्येक पुस्तकासाठी ठेवलेली नाही — कोणतेही पुस्तक बदलले नाही`

### `next.themes.offer`

- **en** (source): This book has themes of its own. Keep them for every book too?
- **es** Español: `Este libro tiene temas propios. ¿Guardarlos también para todos los libros?`
- **fr** Français: `Ce livre a des thèmes à lui. Les garder aussi pour tous les livres ?`
- **de** Deutsch: `Dieses Buch hat eigene Themen. Auch für alle Bücher behalten?`
- **it** Italiano: `Questo libro ha temi suoi. Conservarli anche per ogni libro?`
- **pt** Português: `Este livro tem temas próprios. Guardá-los também para todos os livros?`
- **nl** Nederlands: `Dit boek heeft eigen thema's. Ze ook voor elk boek bewaren?`
- **pl** Polski: `Ta książka ma własne motywy. Zachować je też dla każdej książki?`
- **ru** Русский: `У этой книги есть свои темы. Сохранить их и для каждой книги?`
- **tr** Türkçe: `Bu kitabın kendi temaları var. Bunları her kitap için de saklayalım mı?`
- **ar** العربية: `لهذا الكتاب سمات خاصة به. هل تحتفظ بها لكل كتاب أيضًا؟`
- **ja** 日本語: `この本には独自のテーマがあります。すべての本用にも保存しますか？`
- **zh-Hans** 简体中文: `这本书有自己的主题。也为每本书保留它们吗？`
- **hi** हिन्दी: `इस किताब की अपनी थीम हैं। इन्हें हर किताब के लिए भी रखें?`
- **mr** मराठी: `या पुस्तकाच्या स्वतःच्या थीम आहेत. त्या प्रत्येक पुस्तकासाठीही ठेवायच्या?`

### `next.themes.offerYes`

- **en** (source): Keep them
- **es** Español: `Guardarlos`
- **fr** Français: `Les garder`
- **de** Deutsch: `Behalten`
- **it** Italiano: `Conservali`
- **pt** Português: `Guardá-los`
- **nl** Nederlands: `Bewaar ze`
- **pl** Polski: `Zachowaj je`
- **ru** Русский: `Сохранить`
- **tr** Türkçe: `Sakla`
- **ar** العربية: `احتفظ بها`
- **ja** 日本語: `保存する`
- **zh-Hans** 简体中文: `保留`
- **hi** हिन्दी: `हाँ, रखें`
- **mr** मराठी: `ठेवा`

### `next.themes.offerNo`

- **en** (source): No, thanks
- **es** Español: `No, gracias`
- **fr** Français: `Non, merci`
- **de** Deutsch: `Nein, danke`
- **it** Italiano: `No, grazie`
- **pt** Português: `Não, obrigado`
- **nl** Nederlands: `Nee, bedankt`
- **pl** Polski: `Nie, dziękuję`
- **ru** Русский: `Нет, спасибо`
- **tr** Türkçe: `Hayır, teşekkürler`
- **ar** العربية: `لا، شكرًا`
- **ja** 日本語: `いいえ、結構です`
- **zh-Hans** 简体中文: `不用了，谢谢`
- **hi** हिन्दी: `नहीं, धन्यवाद`
- **mr** मराठी: `नको, धन्यवाद`

### `next.themes.moveOffer`

- **en** (source): Some themes are kept on this device only. Move them to your account, so they follow you to every device?
- **es** Español: `Algunos temas se guardan solo en este dispositivo. ¿Moverlos a tu cuenta para que te sigan a todos los dispositivos?`
- **fr** Français: `Certains thèmes sont gardés sur cet appareil uniquement. Les déplacer vers votre compte pour qu’ils vous suivent sur tous vos appareils ?`
- **de** Deutsch: `Einige Themen sind nur auf diesem Gerät gespeichert. In Ihr Konto verschieben, damit sie Ihnen auf jedes Gerät folgen?`
- **it** Italiano: `Alcuni temi sono conservati solo su questo dispositivo. Spostarli nel tuo account, così ti seguono su ogni dispositivo?`
- **pt** Português: `Alguns temas estão guardados só neste dispositivo. Movê-los para a sua conta, para que o sigam para todos os dispositivos?`
- **nl** Nederlands: `Sommige thema's worden alleen op dit apparaat bewaard. Naar uw account verplaatsen, zodat ze u naar elk apparaat volgen?`
- **pl** Polski: `Niektóre motywy są zachowane tylko na tym urządzeniu. Przenieść je na twoje konto, aby podążały za tobą na każde urządzenie?`
- **ru** Русский: `Некоторые темы хранятся только на этом устройстве. Перенести их в ваш аккаунт, чтобы они следовали за вами на каждое устройство?`
- **tr** Türkçe: `Bazı temalar yalnızca bu cihazda saklanıyor. Her cihazda sizi izlemeleri için hesabınıza taşınsın mı?`
- **ar** العربية: `بعض السمات محفوظة على هذا الجهاز فقط. هل تنقلها إلى حسابك لتتبعك إلى كل جهاز؟`
- **ja** 日本語: `一部のテーマはこのデバイスにのみ保存されています。どのデバイスにも付いてくるように、アカウントへ移しますか？`
- **zh-Hans** 简体中文: `有些主题仅保存在这台设备上。把它们移到你的账户，让它们跟随你到每台设备吗？`
- **hi** हिन्दी: `कुछ थीम सिर्फ़ इसी डिवाइस पर रखी हैं। इन्हें अपने अकाउंट में ले जाएँ, ताकि ये हर डिवाइस पर आपके साथ रहें?`
- **mr** मराठी: `काही थीम फक्त या डिव्हाइसवर ठेवल्या आहेत. त्या तुमच्या अकाउंटमध्ये हलवायच्या, म्हणजे त्या प्रत्येक डिव्हाइसवर तुमच्यासोबत येतील?`

### `next.themes.moveYes`

- **en** (source): Move them
- **es** Español: `Moverlos`
- **fr** Français: `Les déplacer`
- **de** Deutsch: `Verschieben`
- **it** Italiano: `Spostali`
- **pt** Português: `Movê-los`
- **nl** Nederlands: `Verplaats ze`
- **pl** Polski: `Przenieś je`
- **ru** Русский: `Перенести`
- **tr** Türkçe: `Taşı`
- **ar** العربية: `انقلها`
- **ja** 日本語: `移す`
- **zh-Hans** 简体中文: `移动`
- **hi** हिन्दी: `हाँ, ले जाएँ`
- **mr** मराठी: `हलवा`

### `next.themes.deviceSuffix`

- **en** (source):  (this device)
- **es** Español: ` (este dispositivo)`
- **fr** Français: ` (cet appareil)`
- **de** Deutsch: ` (dieses Gerät)`
- **it** Italiano: ` (questo dispositivo)`
- **pt** Português: ` (este dispositivo)`
- **nl** Nederlands: ` (dit apparaat)`
- **pl** Polski: ` (to urządzenie)`
- **ru** Русский: ` (это устройство)`
- **tr** Türkçe: ` (bu cihaz)`
- **ar** العربية: ` (هذا الجهاز)`
- **ja** 日本語: ` （このデバイス）`
- **zh-Hans** 简体中文: ` (这台设备)`
- **hi** हिन्दी: ` (यह डिवाइस)`
- **mr** मराठी: ` (हे डिव्हाइस)`

### `next.themes.conflict`

- **en** (source): “{name}” was changed on another device too. Both are kept: this device’s version is named “(this device)”.
- **es** Español: `«{name}» también se cambió en otro dispositivo. Se conservan ambos: la versión de este dispositivo se llama «(este dispositivo)».`
- **fr** Français: `« {name} » a aussi été modifié sur un autre appareil. Les deux sont gardés : la version de cet appareil s’appelle « (cet appareil) ».`
- **de** Deutsch: `Thema „{name}“ wurde auch auf einem anderen Gerät geändert. Beide bleiben erhalten: Die Version dieses Geräts heißt „(dieses Gerät)“.`
- **it** Italiano: `«{name}» è stato cambiato anche su un altro dispositivo. Restano entrambi: la versione di questo dispositivo si chiama «(questo dispositivo)».`
- **pt** Português: `«{name}» também foi alterado noutro dispositivo. Ficam ambos: a versão deste dispositivo chama-se «(este dispositivo)».`
- **nl** Nederlands: `„{name}” is ook op een ander apparaat gewijzigd. Beide blijven bewaard: de versie van dit apparaat heet „(dit apparaat)”.`
- **pl** Polski: `Motyw „{name}” zmieniono też na innym urządzeniu. Zachowano oba: wersja z tego urządzenia nazywa się „(to urządzenie)”.`
- **ru** Русский: `Тема «{name}» была изменена и на другом устройстве. Сохранены обе: версия с этого устройства называется «(это устройство)».`
- **tr** Türkçe: `“{name}” başka bir cihazda da değiştirildi. İkisi de saklandı: bu cihazın sürümünün adı “(bu cihaz)”.`
- **ar** العربية: `السمة «{name}» تغيّرت على جهاز آخر أيضًا. حُفظت النسختان: تحمل نسخة هذا الجهاز اسم «(هذا الجهاز)».`
- **ja** 日本語: `「{name}」は別のデバイスでも変更されました。両方とも保存してあります。このデバイスの版の名前は「（このデバイス）」です。`
- **zh-Hans** 简体中文: `“{name}”在另一台设备上也被更改了。两份都已保留：这台设备的版本名为“(这台设备)”。`
- **hi** हिन्दी: `“{name}” दूसरे डिवाइस पर भी बदली गई। दोनों रखी गई हैं: इस डिवाइस वाले संस्करण का नाम “(यह डिवाइस)” है।`
- **mr** मराठी: `“{name}” दुसऱ्या डिव्हाइसवरही बदलली गेली. दोन्ही ठेवल्या आहेत: या डिव्हाइसवरच्या आवृत्तीचे नाव “(हे डिव्हाइस)” आहे.`

### `next.themes.full`

- **en** (source): Themes for every book holds at most 200 themes. Remove one, then keep “{name}” again.
- **es** Español: `«Temas para todos los libros» admite como máximo 200 temas. Quita uno y vuelve a guardar «{name}».`
- **fr** Français: `« Thèmes pour tous les livres » contient 200 thèmes au maximum. Retirez-en un, puis gardez de nouveau « {name} ».`
- **de** Deutsch: `„Themen für alle Bücher“ fasst höchstens 200 Themen. Entfernen Sie eines, und behalten Sie dann „{name}“ erneut.`
- **it** Italiano: `«Temi per ogni libro» ne contiene al massimo 200. Rimuovine uno, poi conserva di nuovo «{name}».`
- **pt** Português: `«Temas para todos os livros» guarda no máximo 200 temas. Remova um e volte a guardar «{name}».`
- **nl** Nederlands: `„Thema's voor elk boek” bevat hooguit 200 thema's. Verwijder er een en bewaar „{name}” daarna opnieuw.`
- **pl** Polski: `„Motywy dla każdej książki” mogą liczyć najwyżej 200 motywów. Usuń jeden, a potem zachowaj „{name}” ponownie.`
- **ru** Русский: `В «Темах для каждой книги» помещается не больше 200 тем. Удалите одну, затем сохраните «{name}» снова.`
- **tr** Türkçe: `“Her kitap için temalar” en fazla 200 tema tutar. Birini kaldırın, sonra “{name}” temasını yeniden saklayın.`
- **ar** العربية: `تتّسع «سمات لكل كتاب» لـ 200 سمة على الأكثر. أزل واحدة، ثم احتفظ بـ«{name}» مرة أخرى.`
- **ja** 日本語: `「すべての本で使うテーマ」には最大 200 件まで保存できます。1 件削除してから、「{name}」をもう一度保存してください。`
- **zh-Hans** 简体中文: `“适用于每本书的主题”最多容纳 200 个主题。请移除一个，然后再次保留“{name}”。`
- **hi** हिन्दी: `“हर किताब के लिए थीम” में ज़्यादा से ज़्यादा 200 थीम रह सकती हैं। एक हटाएँ, फिर “{name}” को दोबारा रखें।`
- **mr** मराठी: `“प्रत्येक पुस्तकासाठी थीम” मध्ये जास्तीत जास्त 200 थीम ठेवता येतात. एखादी काढा, मग “{name}” पुन्हा ठेवा.`

### `next.themes.refused`

- **en** (source): “{name}” could not be kept with your account, so it stays on this device.
- **es** Español: `«{name}» no se pudo guardar en tu cuenta, así que se queda solo en este dispositivo.`
- **fr** Français: `« {name} » n’a pas pu être gardé avec votre compte ; il reste sur cet appareil.`
- **de** Deutsch: `Thema „{name}“ konnte nicht mit Ihrem Konto gespeichert werden und bleibt deshalb nur auf diesem Gerät.`
- **it** Italiano: `«{name}» non si è potuto conservare con il tuo account, quindi resta solo su questo dispositivo.`
- **pt** Português: `«{name}» não pôde ser guardado na sua conta, por isso fica só neste dispositivo.`
- **nl** Nederlands: `„{name}” kon niet bij uw account worden bewaard, dus blijft het op dit apparaat.`
- **pl** Polski: `Motywu „{name}” nie udało się zachować na twoim koncie, więc zostaje tylko na tym urządzeniu.`
- **ru** Русский: `Тему «{name}» не удалось сохранить в вашем аккаунте, поэтому она остаётся только на этом устройстве.`
- **tr** Türkçe: `“{name}” hesabınızla saklanamadı, bu yüzden yalnızca bu cihazda kalıyor.`
- **ar** العربية: `تعذّر حفظ السمة «{name}» مع حسابك، لذا تبقى على هذا الجهاز فقط.`
- **ja** 日本語: `「{name}」をアカウントに保存できなかったため、このデバイスにのみ残ります。`
- **zh-Hans** 简体中文: `“{name}”无法保存到你的账户，因此只留在这台设备上。`
- **hi** हिन्दी: `“{name}” आपके अकाउंट के साथ नहीं रखी जा सकी, इसलिए यह इसी डिवाइस पर रहेगी।`
- **mr** मराठी: `“{name}” तुमच्या अकाउंटसोबत ठेवता आली नाही, म्हणून ती या डिव्हाइसवरच राहते.`

## 2. Earlier sets still waiting

These were written in earlier work and are still not signed off. They are listed here by family and count, as the parity audit
(2026-11-12, section 2A, items 1 to 5) names them. Their key lists and English/draft text are NOT copied here: they are in the
reports named below, which are in the `step5-w1` worktree's `docs/superpowers/plans/` (that folder is untracked in git, so it
is not part of this branch).

| # | Family | Count | Where the text and the open questions are |
|---|---|---|---|
| 2A-2 | `lock.*` (lock a Word, manuscript or print export with a password) | 11 keys x 13 languages, drafts. Translation notes on German "sperren" and on Arabic `lock.toggle`. | `lockcopy-report.md`, "For V" 1 |
| 2A-3 | `beta.*` (named beta readers) | 20 keys, English in all 13 languages (not yet translated). | `named-links-report.md`, "For V" 1 |
| 2A-4 | `auth.*` and `backup.*` (authorship record, stamped backups) | 21 keys, machine-drafted in the 12 languages. Also parked: "two date styles in one dialog". The "seal" words that remain in pl, es and ar are left for V to decide. | `authorship-report.md`, "The new keys" and "Still open for you" |
| 2A-5 | `auth.code*` (two-step sign-in code step) | 6 keys x 13 languages. | `account-hardening-report.md`, "Every new user-visible string" |
| 2A-8 | `errs.note` (the error-report note, 13 languages) | 1 key. It still says the error message is sent; only the name and frames are now. New words needed. | `step5-wave7b-report.md`, "Still for V" |

(The brief for this task lists `errs.note` as the fifth item; in the audit it is item 8 of section 2A. It is listed here either way.)

Counts I checked against the generated English pack on 2026-11-12: `lock.*` is 11 keys, `auth.code*` is 6 keys, `errs.note` is 1 key,
and `next.*` is 22 keys. The `beta.*` count (20) and the authorship count (21) are the reports' own; the pack holds 79 `beta.*`
keys and 32 `auth.*` plus 10 `backup.*` keys in all, most of them long since signed off, so the pack alone cannot name which
are the pending ones. The reports are the list.

Total still waiting: 22 (this task) + 11 + 20 + 21 + 6 + 1 = 81 keys, counting each key once however many languages it has.
(That total is of 2026-11-12, sections 1 and 2 only. Section 3 below adds 20 keys (24 until 2026-11-29), section 4 adds 7, section 5 adds 26, section 6 adds 2, section 7 is the two whole Hindi and Marathi packs, section 8 adds 73, section 9 adds 90, section 10 adds 3, section 11 adds 3, section 12 adds 2 (3 until 2026-11-29) and section 13 adds 27. Sets added between those two dates are not listed in this file: for example the 11 shelf-removal keys of 2026-11-20, `BEUK:shelfremove`, are marked as drafts only in `client/index.html`.)

## 3. The export screen: its groups and the proof (20 keys, 2026-11-23; 24 until 2026-11-29)

**2026-11-29:** four of these keys are gone: `proof.note`, `proof.frame`, `proof.linkOff` and `proof.linkBack` were the
scrolling frame's words, and the book viewer replaced the frame. Their entries, and the notes about them, are removed;
20 keys remain in this section.

Studio 2.0's export screen offers a proof of the whole book first and puts the formats in six groups
(`studio/src/export/groups.ts`, `studio/src/export/Proof.tsx`). Its 20 keys are in `client/index.html` `UI_STRINGS`
(the `BEUK:exportproof` block, `EXPORTPROOF_STRINGS`): 12 `expg.*` keys (each group's name and its one line) and 8 `proof.*` keys.
English is the source. The 12 other languages below are drafts written by Claude: not approved, not read by a native speaker.

How the drafts were made:

- The one placeholder (`{error}` in `proof.failed`) is kept byte for byte; `studio/test/export-proof-ui.test.tsx` checks it in every language.
- Words follow the neighbouring 1.0 strings in each language: the shelf, the archive, the box set, beta readers, the submission
  manuscript, trim size and the print check.
- The address form follows each language's shelf strings (for example *tú* in Spanish, *vous* in French, *Sie* in German, *u* in Dutch).
- Quote marks follow each language's 1.0 strings.
- No exclamation marks anywhere (a test checks it).

Points worth a look when you read them:

- `expg.ebook` is the same letters as English in **it** and **pl** ("E-book (EPUB)"): the word is the same there.
- `expg.archive` ("Archive and sharing"): **ru** says "Архив и доступ для читателей" (archive and access for readers), because a bare noun for "sharing" reads oddly there; **es** says "Archivo y compartir".
- **de** uses the *Sie* form (the shelf strings do; the beta-reader strings in the 1.0 pack use *du*).
- **ja** and **zh-Hans** call a section セクション / 章节; check them against the word you want for "section" there.

### `expg.ebook`

- **en** (source): E-book (EPUB)
- **es** Español: `Libro electrónico (EPUB)`
- **fr** Français: `Livre numérique (EPUB)`
- **de** Deutsch: `E-Book (EPUB)`
- **it** Italiano: `E-book (EPUB)`
- **pt** Português: `Livro eletrónico (EPUB)`
- **nl** Nederlands: `E-boek (EPUB)`
- **pl** Polski: `E-book (EPUB)`
- **ru** Русский: `Электронная книга (EPUB)`
- **tr** Türkçe: `E-kitap (EPUB)`
- **ar** العربية: `كتاب إلكتروني (EPUB)`
- **ja** 日本語: `電子書籍（EPUB）`
- **zh-Hans** 简体中文: `电子书（EPUB）`
- **hi** हिन्दी: `ई-बुक (EPUB)`
- **mr** मराठी: `ई-बुक (EPUB)`

### `expg.ebookSub`

- **en** (source): Choose the store, check the package and download the EPUB.
- **es** Español: `Elige la tienda, comprueba el paquete y descarga el EPUB.`
- **fr** Français: `Choisissez la boutique, vérifiez le paquet et téléchargez l'EPUB.`
- **de** Deutsch: `Shop wählen, Paket prüfen und das EPUB herunterladen.`
- **it** Italiano: `Scegli lo store, controlla il pacchetto e scarica l'EPUB.`
- **pt** Português: `Escolha a loja, verifique o pacote e transfira o EPUB.`
- **nl** Nederlands: `Kies de winkel, controleer het pakket en download de EPUB.`
- **pl** Polski: `Wybierz sklep, sprawdź pakiet i pobierz EPUB.`
- **ru** Русский: `Выберите магазин, проверьте пакет и скачайте EPUB.`
- **tr** Türkçe: `Mağazayı seçin, paketi denetleyin ve EPUB'ı indirin.`
- **ar** العربية: `اختر المتجر، وافحص الحزمة، ونزّل ملف EPUB.`
- **ja** 日本語: `ストアを選び、パッケージを確認して、EPUBをダウンロードします。`
- **zh-Hans** 简体中文: `选择书店，检查文件包，下载 EPUB。`
- **hi** हिन्दी: `स्टोर चुनें, पैकेज की जाँच करें और EPUB डाउनलोड करें।`
- **mr** मराठी: `स्टोअर निवडा, पॅकेज तपासा आणि EPUB डाउनलोड करा.`

### `expg.print`

- **en** (source): Print
- **es** Español: `Impresión`
- **fr** Français: `Impression`
- **de** Deutsch: `Druck`
- **it** Italiano: `Stampa`
- **pt** Português: `Impressão`
- **nl** Nederlands: `Druk`
- **pl** Polski: `Druk`
- **ru** Русский: `Печать`
- **tr** Türkçe: `Baskı`
- **ar** العربية: `الطباعة`
- **ja** 日本語: `印刷`
- **zh-Hans** 简体中文: `印刷`
- **hi** हिन्दी: `प्रिंट`
- **mr** मराठी: `प्रिंट`

### `expg.printSub`

- **en** (source): Trim size, margins, the print check and the print-ready PDF.
- **es** Español: `Tamaño de corte, márgenes, la comprobación previa y el PDF listo para imprimir.`
- **fr** Français: `Format de coupe, marges, contrôle prépresse et PDF prêt à imprimer.`
- **de** Deutsch: `Beschnittformat, Ränder, Druckvorstufen-Prüfung und das druckfertige PDF.`
- **it** Italiano: `Formato di taglio, margini, controllo prestampa e PDF pronto per la stampa.`
- **pt** Português: `Tamanho de corte, margens, verificação pré-impressão e o PDF pronto para impressão.`
- **nl** Nederlands: `Snijformaat, marges, de drukvoorcontrole en de drukklare pdf.`
- **pl** Polski: `Format cięcia, marginesy, kontrola przeddrukowa i PDF gotowy do druku.`
- **ru** Русский: `Обрезной формат, поля, предпечатная проверка и PDF, готовый к печати.`
- **tr** Türkçe: `Kesim boyutu, kenar boşlukları, baskı öncesi kontrol ve baskıya hazır PDF.`
- **ar** العربية: `حجم القص، والهوامش، والفحص قبل الطباعة، وملف PDF الجاهز للطباعة.`
- **ja** 日本語: `仕上がりサイズ、余白、印刷プリフライト、印刷用PDF。`
- **zh-Hans** 简体中文: `裁切尺寸、页边距、印前检查和可印刷 PDF。`
- **hi** हिन्दी: `ट्रिम साइज़, मार्जिन, प्रिंट की जाँच और प्रिंट के लिए तैयार PDF।`
- **mr** मराठी: `ट्रिम साइझ, समास, प्रिंट तपासणी आणि प्रिंटसाठी तयार PDF.`

### `expg.files`

- **en** (source): Manuscript and other files
- **es** Español: `Manuscrito y otros archivos`
- **fr** Français: `Manuscrit et autres fichiers`
- **de** Deutsch: `Manuskript und andere Dateien`
- **it** Italiano: `Manoscritto e altri file`
- **pt** Português: `Manuscrito e outros ficheiros`
- **nl** Nederlands: `Manuscript en andere bestanden`
- **pl** Polski: `Maszynopis i inne pliki`
- **ru** Русский: `Рукопись и другие файлы`
- **tr** Türkçe: `Müsvedde ve diğer dosyalar`
- **ar** العربية: `المخطوطة وملفات أخرى`
- **ja** 日本語: `原稿とその他のファイル`
- **zh-Hans** 简体中文: `稿件和其他文件`
- **hi** हिन्दी: `पांडुलिपि और दूसरी फ़ाइलें`
- **mr** मराठी: `हस्तलिखित आणि इतर फाइल`

### `expg.filesSub`

- **en** (source): Markdown, a web page, Word and the submission manuscript.
- **es** Español: `Markdown, una página web, Word y el manuscrito para envío.`
- **fr** Français: `Markdown, une page web, Word et le manuscrit de soumission.`
- **de** Deutsch: `Markdown, eine Webseite, Word und das Einsendungsmanuskript.`
- **it** Italiano: `Markdown, una pagina web, Word e il manoscritto per l'invio.`
- **pt** Português: `Markdown, uma página web, Word e o manuscrito para submissão.`
- **nl** Nederlands: `Markdown, een webpagina, Word en het inzendmanuscript.`
- **pl** Polski: `Markdown, strona internetowa, Word i maszynopis do wysyłki.`
- **ru** Русский: `Markdown, веб-страница, Word и рукопись для подачи.`
- **tr** Türkçe: `Markdown, bir web sayfası, Word ve gönderim müsveddesi.`
- **ar** العربية: `Markdown، وصفحة ويب، وWord، ومخطوطة التقديم.`
- **ja** 日本語: `Markdown、ウェブページ、Word、投稿用原稿。`
- **zh-Hans** 简体中文: `Markdown、网页、Word 和投稿稿件。`
- **hi** हिन्दी: `Markdown, वेब पेज, Word और भेजने के लिए पांडुलिपि।`
- **mr** मराठी: `Markdown, वेब पान, Word आणि पाठवण्यासाठीचे हस्तलिखित.`

### `expg.audio`

- **en** (source): Audiobook script
- **es** Español: `Guion de audiolibro`
- **fr** Français: `Script de livre audio`
- **de** Deutsch: `Hörbuch-Skript`
- **it** Italiano: `Copione per audiolibro`
- **pt** Português: `Guião de audiolivro`
- **nl** Nederlands: `Luisterboekscript`
- **pl** Polski: `Skrypt audiobooka`
- **ru** Русский: `Сценарий аудиокниги`
- **tr** Türkçe: `Sesli kitap metni`
- **ar** العربية: `نص الكتاب الصوتي`
- **ja** 日本語: `オーディオブック台本`
- **zh-Hans** 简体中文: `有声书脚本`
- **hi** हिन्दी: `ऑडियोबुक स्क्रिप्ट`
- **mr** मराठी: `ऑडिओबुक स्क्रिप्ट`

### `expg.audioSub`

- **en** (source): Narrator scripts in ACX order.
- **es** Español: `Guiones para el narrador en el orden de ACX.`
- **fr** Français: `Des scripts de narration dans l'ordre ACX.`
- **de** Deutsch: `Sprecherskripte in ACX-Reihenfolge.`
- **it** Italiano: `Copioni per il narratore nell'ordine ACX.`
- **pt** Português: `Guiões para o narrador na ordem ACX.`
- **nl** Nederlands: `Vertellersscripts in ACX-volgorde.`
- **pl** Polski: `Skrypty dla lektora w kolejności ACX.`
- **ru** Русский: `Сценарии для чтеца в порядке ACX.`
- **tr** Türkçe: `ACX sırasına göre anlatıcı metinleri.`
- **ar** العربية: `نصوص للراوي بترتيب ACX.`
- **ja** 日本語: `ACXの順序で並べたナレーター用台本。`
- **zh-Hans** 简体中文: `按 ACX 顺序排列的朗读者脚本。`
- **hi** हिन्दी: `ACX के क्रम में कथावाचक के लिए स्क्रिप्ट।`
- **mr** मराठी: `ACX क्रमाने निवेदकासाठी स्क्रिप्ट.`

### `expg.boxset`

- **en** (source): Box set
- **es** Español: `Estuche`
- **fr** Français: `Coffret`
- **de** Deutsch: `Box-Set`
- **it** Italiano: `Cofanetto`
- **pt** Português: `Conjunto`
- **nl** Nederlands: `Boxset`
- **pl** Polski: `Zestaw`
- **ru** Русский: `Бокс-сет`
- **tr** Türkçe: `Kutu seti`
- **ar** العربية: `مجموعة صندوقية`
- **ja** 日本語: `ボックスセット`
- **zh-Hans** 简体中文: `套装`
- **hi** हिन्दी: `बॉक्स सेट`
- **mr** मराठी: `बॉक्स सेट`

### `expg.boxsetSub`

- **en** (source): Several books in one EPUB.
- **es** Español: `Varios libros en un solo EPUB.`
- **fr** Français: `Plusieurs livres dans un seul EPUB.`
- **de** Deutsch: `Mehrere Bücher in einem EPUB.`
- **it** Italiano: `Più libri in un solo EPUB.`
- **pt** Português: `Vários livros num só EPUB.`
- **nl** Nederlands: `Meerdere boeken in één EPUB.`
- **pl** Polski: `Kilka książek w jednym EPUB.`
- **ru** Русский: `Несколько книг в одном EPUB.`
- **tr** Türkçe: `Tek bir EPUB içinde birkaç kitap.`
- **ar** العربية: `عدة كتب في ملف EPUB واحد.`
- **ja** 日本語: `複数の本を1つのEPUBに。`
- **zh-Hans** 简体中文: `多本书合为一个 EPUB。`
- **hi** हिन्दी: `कई किताबें एक EPUB में।`
- **mr** मराठी: `एकाच EPUB मध्ये अनेक पुस्तके.`

### `expg.archive`

- **en** (source): Archive and sharing
- **es** Español: `Archivo y compartir`
- **fr** Français: `Archive et partage`
- **de** Deutsch: `Archiv und Teilen`
- **it** Italiano: `Archivio e condivisione`
- **pt** Português: `Arquivo e partilha`
- **nl** Nederlands: `Archief en delen`
- **pl** Polski: `Archiwum i udostępnianie`
- **ru** Русский: `Архив и доступ для читателей`
- **tr** Türkçe: `Arşiv ve paylaşım`
- **ar** العربية: `الأرشيف والمشاركة`
- **ja** 日本語: `保管庫と共有`
- **zh-Hans** 简体中文: `存档与分享`
- **hi** हिन्दी: `संग्रह और शेयर करना`
- **mr** मराठी: `संग्रह आणि शेअरिंग`

### `expg.archiveSub`

- **en** (source): Finished files kept on your shelf, and reading links for beta readers.
- **es** Español: `Archivos terminados guardados en tu estantería y enlaces de lectura para lectores beta.`
- **fr** Français: `Les fichiers terminés gardés sur votre étagère, et les liens de lecture pour vos bêta-lecteurs.`
- **de** Deutsch: `Fertige Dateien in Ihrem Regal und Leselinks für Testleser.`
- **it** Italiano: `I file finiti conservati nella tua libreria e i link di lettura per i beta reader.`
- **pt** Português: `Ficheiros terminados guardados na sua estante e ligações de leitura para leitores beta.`
- **nl** Nederlands: `Afgeronde bestanden op uw boekenplank, en leeslinks voor proeflezers.`
- **pl** Polski: `Gotowe pliki przechowywane na twojej półce oraz linki do czytania dla betaczytelników.`
- **ru** Русский: `Готовые файлы на вашей полке и ссылки для чтения для бета-читателей.`
- **tr** Türkçe: `Rafınızda saklanan bitmiş dosyalar ve beta okurlar için okuma bağlantıları.`
- **ar** العربية: `الملفات المنجزة المحفوظة على رفّك، وروابط القراءة للقرّاء التجريبيين.`
- **ja** 日本語: `本棚に保管した完成ファイルと、ベータ読者向けの閲覧リンク。`
- **zh-Hans** 简体中文: `保存在你书架上的成品文件，以及给试读读者的阅读链接。`
- **hi** हिन्दी: `आपके शेल्फ़ पर रखी तैयार फ़ाइलें, और बीटा पाठकों के लिए पढ़ने के लिंक।`
- **mr** मराठी: `तुमच्या शेल्फवर ठेवलेल्या तयार फाइल, आणि बीटा वाचकांसाठी वाचनाच्या लिंक.`

### `proof.h`

- **en** (source): See the whole book first
- **es** Español: `Mira primero el libro entero`
- **fr** Français: `Voir d'abord le livre en entier`
- **de** Deutsch: `Erst das ganze Buch ansehen`
- **it** Italiano: `Guarda prima il libro intero`
- **pt** Português: `Veja primeiro o livro inteiro`
- **nl** Nederlands: `Bekijk eerst het hele boek`
- **pl** Polski: `Najpierw zobacz całą książkę`
- **ru** Русский: `Сначала посмотрите книгу целиком`
- **tr** Türkçe: `Önce kitabın tamamına bakın`
- **ar** العربية: `شاهد الكتاب كاملًا أولًا`
- **ja** 日本語: `まず本全体を見る`
- **zh-Hans** 简体中文: `先看完整本书`
- **hi** हिन्दी: `पहले पूरी किताब देखें`
- **mr** मराठी: `आधी पूर्ण पुस्तक पाहा`

### `proof.sub`

- **en** (source): You can go through the whole book, first page to last, before you export it. Every export works without this.
- **es** Español: `Puedes recorrer el libro entero, de la primera página a la última, antes de exportarlo. Todas las exportaciones funcionan sin este paso.`
- **fr** Français: `Vous pouvez parcourir le livre en entier, de la première page à la dernière, avant de l'exporter. Tous les exports fonctionnent sans cette étape.`
- **de** Deutsch: `Sie können das ganze Buch von der ersten bis zur letzten Seite durchgehen, bevor Sie es exportieren. Jeder Export funktioniert auch ohne diesen Schritt.`
- **it** Italiano: `Puoi scorrere il libro intero, dalla prima pagina all'ultima, prima di esportarlo. Ogni esportazione funziona anche senza questo passaggio.`
- **pt** Português: `Pode percorrer o livro inteiro, da primeira página à última, antes de o exportar. Todas as exportações funcionam sem este passo.`
- **nl** Nederlands: `U kunt het hele boek doorlopen, van de eerste tot de laatste pagina, voordat u het exporteert. Elke export werkt ook zonder deze stap.`
- **pl** Polski: `Możesz przejrzeć całą książkę, od pierwszej strony do ostatniej, zanim ją wyeksportujesz. Każdy eksport działa także bez tego kroku.`
- **ru** Русский: `Перед экспортом можно пройти всю книгу от первой страницы до последней. Любой экспорт работает и без этого шага.`
- **tr** Türkçe: `Dışa aktarmadan önce kitabın tamamını ilk sayfadan son sayfaya kadar gözden geçirebilirsiniz. Her dışa aktarma bu adım olmadan da çalışır.`
- **ar** العربية: `يمكنك تصفّح الكتاب كاملًا، من صفحته الأولى إلى الأخيرة، قبل تصديره. كل تصدير يعمل من دون هذه الخطوة.`
- **ja** 日本語: `書き出す前に、最初のページから最後のページまで本全体を通して確認できます。確認しなくても、どの書き出しも使えます。`
- **zh-Hans** 简体中文: `导出之前，你可以把整本书从第一页看到最后一页。不看也可以，任何导出都照常可用。`
- **hi** हिन्दी: `एक्सपोर्ट करने से पहले आप पूरी किताब, पहले पेज से आखिरी तक, देख सकते हैं। हर एक्सपोर्ट इसके बिना भी काम करता है।`
- **mr** मराठी: `एक्सपोर्ट करण्याआधी तुम्ही पहिल्या पानापासून शेवटच्या पानापर्यंत पूर्ण पुस्तक पाहू शकता. हे न करताही प्रत्येक एक्सपोर्ट चालतो.`

### `proof.read`

- **en** (source): Read the whole book on screen
- **es** Español: `Leer el libro entero en pantalla`
- **fr** Français: `Lire le livre en entier à l'écran`
- **de** Deutsch: `Das ganze Buch am Bildschirm lesen`
- **it** Italiano: `Leggi il libro intero a schermo`
- **pt** Português: `Ler o livro inteiro no ecrã`
- **nl** Nederlands: `Het hele boek op het scherm lezen`
- **pl** Polski: `Przeczytaj całą książkę na ekranie`
- **ru** Русский: `Прочитать всю книгу на экране`
- **tr** Türkçe: `Kitabın tamamını ekranda oku`
- **ar** العربية: `اقرأ الكتاب كاملًا على الشاشة`
- **ja** 日本語: `本全体を画面で読む`
- **zh-Hans** 简体中文: `在屏幕上通读整本书`
- **hi** हिन्दी: `पूरी किताब स्क्रीन पर पढ़ें`
- **mr** मराठी: `पूर्ण पुस्तक स्क्रीनवर वाचा`

### `proof.print`

- **en** (source): Turn the print pages
- **es** Español: `Pasar las páginas impresas`
- **fr** Français: `Tourner les pages imprimées`
- **de** Deutsch: `Die Druckseiten durchblättern`
- **it** Italiano: `Sfoglia le pagine di stampa`
- **pt** Português: `Folhear as páginas de impressão`
- **nl** Nederlands: `Door de drukpagina's bladeren`
- **pl** Polski: `Przewracaj strony do druku`
- **ru** Русский: `Листать печатные страницы`
- **tr** Türkçe: `Baskı sayfalarını çevir`
- **ar** العربية: `قلّب صفحات الطباعة`
- **ja** 日本語: `印刷ページをめくる`
- **zh-Hans** 简体中文: `翻看印刷页面`
- **hi** हिन्दी: `प्रिंट के पेज पलटें`
- **mr** मराठी: `प्रिंटची पाने उलटा`

### `proof.title`

- **en** (source): The whole book, first page to last
- **es** Español: `El libro entero, de la primera página a la última`
- **fr** Français: `Le livre en entier, de la première page à la dernière`
- **de** Deutsch: `Das ganze Buch, von der ersten bis zur letzten Seite`
- **it** Italiano: `Il libro intero, dalla prima pagina all'ultima`
- **pt** Português: `O livro inteiro, da primeira página à última`
- **nl** Nederlands: `Het hele boek, van de eerste tot de laatste pagina`
- **pl** Polski: `Cała książka, od pierwszej strony do ostatniej`
- **ru** Русский: `Вся книга, от первой страницы до последней`
- **tr** Türkçe: `Kitabın tamamı, ilk sayfadan son sayfaya`
- **ar** العربية: `الكتاب كاملًا، من الصفحة الأولى إلى الأخيرة`
- **ja** 日本語: `本全体、最初のページから最後のページまで`
- **zh-Hans** 简体中文: `整本书，从第一页到最后一页`
- **hi** हिन्दी: `पूरी किताब, पहले पेज से आखिरी तक`
- **mr** मराठी: `पूर्ण पुस्तक, पहिल्या पानापासून शेवटपर्यंत`

### `proof.preparing`

- **en** (source): Preparing the book…
- **es** Español: `Preparando el libro…`
- **fr** Français: `Préparation du livre…`
- **de** Deutsch: `Das Buch wird vorbereitet…`
- **it** Italiano: `Preparazione del libro…`
- **pt** Português: `A preparar o livro…`
- **nl** Nederlands: `Het boek wordt voorbereid…`
- **pl** Polski: `Przygotowywanie książki…`
- **ru** Русский: `Книга готовится…`
- **tr** Türkçe: `Kitap hazırlanıyor…`
- **ar** العربية: `جارٍ تجهيز الكتاب…`
- **ja** 日本語: `本を準備しています…`
- **zh-Hans** 简体中文: `正在准备这本书…`
- **hi** हिन्दी: `किताब तैयार हो रही है…`
- **mr** मराठी: `पुस्तक तयार होत आहे…`

### `proof.empty`

- **en** (source): There is nothing to show yet: every section of this book is empty or left out of the book.
- **es** Español: `Todavía no hay nada que mostrar: todas las secciones de este libro están vacías o fuera del libro.`
- **fr** Français: `Il n'y a encore rien à montrer : toutes les sections de ce livre sont vides ou laissées hors du livre.`
- **de** Deutsch: `Es gibt noch nichts zu zeigen: Jeder Abschnitt dieses Buchs ist leer oder nicht ins Buch aufgenommen.`
- **it** Italiano: `Non c'è ancora niente da mostrare: tutte le sezioni di questo libro sono vuote o escluse dal libro.`
- **pt** Português: `Ainda não há nada para mostrar: todas as secções deste livro estão vazias ou fora do livro.`
- **nl** Nederlands: `Er is nog niets te tonen: elke sectie van dit boek is leeg of buiten het boek gelaten.`
- **pl** Polski: `Nie ma jeszcze nic do pokazania: każda sekcja tej książki jest pusta albo pominięta w książce.`
- **ru** Русский: `Показывать пока нечего: все разделы этой книги пусты или не включены в книгу.`
- **tr** Türkçe: `Henüz gösterilecek bir şey yok: bu kitabın her bölümü boş ya da kitabın dışında bırakılmış.`
- **ar** العربية: `لا شيء يُعرض بعد: كل أقسام هذا الكتاب فارغة أو مستبعدة من الكتاب.`
- **ja** 日本語: `まだ表示するものがありません。この本のセクションはすべて空か、本から外されています。`
- **zh-Hans** 简体中文: `还没有可显示的内容：这本书的每个章节都是空的，或未收入书中。`
- **hi** हिन्दी: `अभी दिखाने के लिए कुछ नहीं है: इस किताब का हर सेक्शन खाली है या किताब से बाहर रखा गया है।`
- **mr** मराठी: `अजून दाखवण्यासारखे काही नाही: या पुस्तकाचा प्रत्येक विभाग रिकामा आहे किंवा पुस्तकातून वगळलेला आहे.`

### `proof.failed`

- **en** (source): The book could not be prepared. The error was: {error}
- **es** Español: `No se pudo preparar el libro. El error fue: {error}`
- **fr** Français: `Le livre n'a pas pu être préparé. L'erreur était : {error}`
- **de** Deutsch: `Das Buch konnte nicht vorbereitet werden. Der Fehler war: {error}`
- **it** Italiano: `Non è stato possibile preparare il libro. L'errore era: {error}`
- **pt** Português: `Não foi possível preparar o livro. O erro foi: {error}`
- **nl** Nederlands: `Het boek kon niet worden voorbereid. De fout was: {error}`
- **pl** Polski: `Nie udało się przygotować książki. Błąd: {error}`
- **ru** Русский: `Не удалось подготовить книгу. Ошибка: {error}`
- **tr** Türkçe: `Kitap hazırlanamadı. Hata şuydu: {error}`
- **ar** العربية: `تعذّر تجهيز الكتاب. الخطأ: {error}`
- **ja** 日本語: `本を準備できませんでした。エラー：{error}`
- **zh-Hans** 简体中文: `无法准备这本书。错误：{error}`
- **hi** हिन्दी: `किताब तैयार नहीं हो सकी। गड़बड़ी यह थी: {error}`
- **mr** मराठी: `पुस्तक तयार करता आले नाही. त्रुटी अशी होती: {error}`

## 4. Poem Mode (7 keys, 2026-11-24)

Poem Mode marks a chapter as a poem (`studio/src/editor/PoemMode.tsx`, `poem.ts`). Its 7 keys are in `client/index.html` `UI_STRINGS`
(the `BEUK:poemmode` block, `POEMMODE_STRINGS`). English is the source. The 12 other languages below are drafts written by Claude:
not approved, not read by a native speaker.

What each one is:

- `poem.mode`: the name of the P button in the editor's toolbar (its tooltip and what a screen reader says) and the label of the strip under the toolbar. The stylesheet shows the label in capitals where the script has them.
- `poem.alignAria`: what a screen reader calls the Centred / Left choice. It is never shown on screen.
- `poem.titlePh`: the placeholder of the chapter-title field while a poem has no text yet. A placeholder only: it is never written to the book.
- `poem.ghost1`, `poem.ghost2`, `poem.ghost3`: the three starter lines shown in an empty poem, one under the other. They read on from one another, so each language keeps the ellipsis at the end of the first, at both ends of the second and at the start of the third (a test checks that). They are never written to the book.
- `tool.verseInPoem`: the tooltip of the Verse tool while it is switched off in a poem. It opens with the language's own name for the Verse tool (`tool.verse`) and a dash, as `tool.verseTitle` does.

Not new, and so not on this list: the two choices themselves use the cover maker's existing words, `creator.alignCenter` and `creator.alignLeft`
(and `creator.alignRight` in a right-to-left book, where a "left" poem ranges at the right). The letter on the button is a "P" in every language.

How the drafts were made:

- The address form follows each language's neighbouring strings (*tú* in Spanish, *vous* in French, *Sie* in German, *tu* in Italian, *u* in Dutch, the polite forms in Portuguese, Russian and Turkish).
- The Enter key is named as each language's existing strings name it (`insights.tipOpen`, `ol.kbdHint`): *Intro*, *Entrée*, *Eingabe*, *Invio*, and *Enter* elsewhere.
- No exclamation marks and no placeholders anywhere (a test checks both).

Points worth a look when you read them:

- "Poem" against "verse": the Verse tool already has a name in each language (`tool.verse`: *Verso*, *Vers*, *Versi*, *Wiersz*, *Стихи*, *Şiir*, *شعر*, *韻文*, *诗行*). `poem.mode` uses the word for a poem (*poema*, *poème*, *Gedicht*, *poesia*, *gedicht*, *wiersz*, *стихотворение*, *şiir*, *قصيدة*, *詩*, *诗歌*). In **pl** and **tr** the two are the same word, so `tool.verseInPoem` reads a little doubled there ("Wiersz — … rozdział jest wierszem", "Şiir — … bir şiir").
- "Line" against "verse line": the starter lines say *verso*, *vers*, *wers* and *dize* in **es**, **fr**, **it**, **pt**, **pl** and **tr**, and "line" (*Zeile*, *regel*, *строка*, *سطر*, *行*) in **de**, **nl**, **ru**, **ar**, **ja** and **zh-Hans**.
- "Stanza": *estrofa*, *strophe*, *Strophe*, *strofa*, *estrofe*, *strofe*, *strofa*, *строфа*, *kıta*, *مقطع*, *連*, *节*. Check **ar**, **ja** and **zh-Hans** against the word you want.
- `poem.titlePh` in **pl** says "give your poem a title" (*Nadaj tytuł*), because "name" reads oddly there.
- **de** `poem.ghost2` names the key *Eingabe*, as the other German strings do.

### `poem.mode`

- **en** (source): Poem Mode
- **es** Español: `Modo poema`
- **fr** Français: `Mode poème`
- **de** Deutsch: `Gedichtmodus`
- **it** Italiano: `Modalità poesia`
- **pt** Português: `Modo poema`
- **nl** Nederlands: `Gedichtmodus`
- **pl** Polski: `Tryb wiersza`
- **ru** Русский: `Режим стихотворения`
- **tr** Türkçe: `Şiir Modu`
- **ar** العربية: `وضع القصيدة`
- **ja** 日本語: `詩モード`
- **zh-Hans** 简体中文: `诗歌模式`
- **hi** हिन्दी: `कविता मोड`
- **mr** मराठी: `कविता मोड`

### `poem.alignAria`

- **en** (source): How the lines of the poem are set
- **es** Español: `Cómo se colocan los versos del poema`
- **fr** Français: `Disposition des vers du poème`
- **de** Deutsch: `Ausrichtung der Gedichtzeilen`
- **it** Italiano: `Come sono disposti i versi della poesia`
- **pt** Português: `Como ficam dispostos os versos do poema`
- **nl** Nederlands: `Hoe de regels van het gedicht worden gezet`
- **pl** Polski: `Układ wersów wiersza`
- **ru** Русский: `Как выровнены строки стихотворения`
- **tr** Türkçe: `Şiirin dizelerinin hizalanması`
- **ar** العربية: `طريقة محاذاة أسطر القصيدة`
- **ja** 日本語: `詩の行の揃え方`
- **zh-Hans** 简体中文: `诗行的对齐方式`
- **hi** हिन्दी: `कविता की पंक्तियाँ कैसे रखी जाएँ`
- **mr** मराठी: `कवितेच्या ओळी कशा मांडल्या आहेत`

### `poem.titlePh`

- **en** (source): Name your poem
- **es** Español: `Ponle nombre a tu poema`
- **fr** Français: `Donnez un nom à votre poème`
- **de** Deutsch: `Geben Sie Ihrem Gedicht einen Namen`
- **it** Italiano: `Dai un nome alla tua poesia`
- **pt** Português: `Dê um nome ao seu poema`
- **nl** Nederlands: `Geef uw gedicht een naam`
- **pl** Polski: `Nadaj tytuł swojemu wierszowi`
- **ru** Русский: `Дайте название своему стихотворению`
- **tr** Türkçe: `Şiirinize bir ad verin`
- **ar** العربية: `سمِّ قصيدتك`
- **ja** 日本語: `詩に名前をつけましょう`
- **zh-Hans** 简体中文: `给你的诗起个名字`
- **hi** हिन्दी: `अपनी कविता का नाम रखें`
- **mr** मराठी: `तुमच्या कवितेला नाव द्या`

### `poem.ghost1`

- **en** (source): Write your first line here…
- **es** Español: `Escribe aquí tu primer verso…`
- **fr** Français: `Écrivez ici votre premier vers…`
- **de** Deutsch: `Schreiben Sie hier Ihre erste Zeile…`
- **it** Italiano: `Scrivi qui il tuo primo verso…`
- **pt** Português: `Escreva aqui o seu primeiro verso…`
- **nl** Nederlands: `Schrijf hier uw eerste regel…`
- **pl** Polski: `Napisz tutaj pierwszy wers…`
- **ru** Русский: `Напишите здесь первую строку…`
- **tr** Türkçe: `İlk dizenizi buraya yazın…`
- **ar** العربية: `اكتب سطرك الأول هنا…`
- **ja** 日本語: `ここに最初の行を書きます…`
- **zh-Hans** 简体中文: `在这里写下第一行…`
- **hi** हिन्दी: `अपनी पहली पंक्ति यहाँ लिखें…`
- **mr** मराठी: `तुमची पहिली ओळ इथे लिहा…`

### `poem.ghost2`

- **en** (source): …press Enter for the next one…
- **es** Español: `…pulsa Intro para el siguiente…`
- **fr** Français: `…appuyez sur Entrée pour le suivant…`
- **de** Deutsch: `…drücken Sie Eingabe für die nächste…`
- **it** Italiano: `…premi Invio per il successivo…`
- **pt** Português: `…prima Enter para o seguinte…`
- **nl** Nederlands: `…druk op Enter voor de volgende…`
- **pl** Polski: `…naciśnij Enter, aby zacząć następny…`
- **ru** Русский: `…нажмите Enter, чтобы начать следующую…`
- **tr** Türkçe: `…sonraki dize için Enter’a basın…`
- **ar** العربية: `…واضغط Enter للسطر التالي…`
- **ja** 日本語: `…Enter キーで次の行へ…`
- **zh-Hans** 简体中文: `…按 Enter 写下一行…`
- **hi** हिन्दी: `…अगली पंक्ति के लिए Enter दबाएँ…`
- **mr** मराठी: `…पुढच्या ओळीसाठी Enter दाबा…`

### `poem.ghost3`

- **en** (source): …and a blank line starts a new stanza.
- **es** Español: `…y una línea en blanco empieza una estrofa nueva.`
- **fr** Français: `…et une ligne vide commence une nouvelle strophe.`
- **de** Deutsch: `…und eine Leerzeile beginnt eine neue Strophe.`
- **it** Italiano: `…e una riga vuota inizia una nuova strofa.`
- **pt** Português: `…e uma linha em branco começa uma nova estrofe.`
- **nl** Nederlands: `…en een lege regel begint een nieuwe strofe.`
- **pl** Polski: `…a pusta linia zaczyna nową strofę.`
- **ru** Русский: `…а пустая строка начинает новую строфу.`
- **tr** Türkçe: `…boş bir satır da yeni bir kıta başlatır.`
- **ar** العربية: `…وسطر فارغ يبدأ مقطعًا جديدًا.`
- **ja** 日本語: `…空行を入れると、新しい連が始まります。`
- **zh-Hans** 简体中文: `…空一行就开始新的一节。`
- **hi** हिन्दी: `…और एक खाली पंक्ति से नया छंद शुरू होता है।`
- **mr** मराठी: `…आणि एक रिकामी ओळ नवे कडवे सुरू करते.`

### `tool.verseInPoem`

- **en** (source): Verse — not needed here: this whole chapter is a poem, so every line break is kept already
- **es** Español: `Verso — aquí no hace falta: todo el capítulo es un poema, así que cada salto de línea ya se conserva`
- **fr** Français: `Vers — inutile ici : tout le chapitre est un poème, chaque retour à la ligne est donc déjà gardé`
- **de** Deutsch: `Vers — hier nicht nötig: Das ganze Kapitel ist ein Gedicht, jeder Zeilenumbruch bleibt also schon erhalten`
- **it** Italiano: `Versi — qui non serve: tutto il capitolo è una poesia, quindi ogni a capo è già conservato`
- **pt** Português: `Verso — aqui não é preciso: o capítulo inteiro é um poema, por isso cada quebra de linha já é mantida`
- **nl** Nederlands: `Vers — hier niet nodig: het hele hoofdstuk is een gedicht, dus elke regelafbreking blijft al behouden`
- **pl** Polski: `Wiersz — tutaj niepotrzebny: cały rozdział jest wierszem, więc każdy podział wiersza jest już zachowany`
- **ru** Русский: `Стихи — здесь не нужно: вся глава уже стихотворение, поэтому каждый перенос строки сохраняется`
- **tr** Türkçe: `Şiir — burada gerekmez: bölümün tamamı bir şiir, bu yüzden her satır sonu zaten korunuyor`
- **ar** العربية: `شعر — لا حاجة إليه هنا: الفصل كله قصيدة، ولذلك فكل فاصل أسطر محفوظ أصلًا`
- **ja** 日本語: `韻文 — ここでは不要です。この章全体が詩なので、改行はすべてそのまま保たれます`
- **zh-Hans** 简体中文: `诗行 — 这里不需要：整章都是一首诗，所以每个换行都已保留`
- **hi** हिन्दी: `पद्य — यहाँ ज़रूरत नहीं: यह पूरा अध्याय एक कविता है, इसलिए हर पंक्ति-विराम पहले से ही बना रहता है`
- **mr** मराठी: `पद्य — इथे गरज नाही: हे पूर्ण प्रकरणच कविता आहे, म्हणून प्रत्येक ओळ-खंड आधीच जपला जातो`

## 5. "Use on every chapter" (26 keys, 2026-11-24)

At the end of a chapter's settings the studio offers "Use on every chapter…": that chapter's backdrop, drop cap,
small-caps lead-in or plate fit copied to every other chapter (`studio/src/chapters/EveryChapter.tsx`, `everych.ts`).
Its 26 keys are in `client/index.html` `UI_STRINGS` (the `BEUK:everychapter` block, `EVERYCHAPTER_STRINGS`), all `everych.*`.
English is the source. The 12 other languages below are drafts written by Claude: not approved, not read by a native speaker.

How the drafts were made:

- Placeholders (`{n}`, `{total}`, `{value}`, `{snap}`, `{list}`, `{setting}`, `{error}`) are kept byte for byte;
  `studio/test/every-chapter.test.tsx` checks it in every language, and that no string has an exclamation mark.
- No plural forms. Every count stands after a colon ("Other chapters that would change: {n} of {total}"), so one string
  fits every count in every language, Polish, Russian and Arabic included. No key has a `Plural` twin.
- Words follow the neighbouring 1.0 strings in each language: chapter, section, Part dividers (`chop.mergePart`),
  the body, front and back matter (`side.groupBody`, `side.groupFront`, `side.groupBack`), the export
  (`side.includeInExport`), backdrop, opening plate, settings (`set.title`), snapshot and History (`chop.undoChanged`),
  Undo (`chop.undo`). The address form and the quote marks follow each language's 1.0 strings.
- `everych.back` quotes the name History gives the snapshot through `{snap}`, which the studio fills with that
  language's own `history.auto.chapterop` ("Before a chapter change"), so the two cannot drift.
- Three of the dialog's four row names are not new keys: they are the chapter settings' own labels (`editor.backdrop`,
  `editor.dropCap`, `editor.smallCaps`). The fourth is new, `everych.plateFit` ("Plate fit"): the settings' own label
  there is "Fit" (`editor.plateFit`), which says enough only under the plate row; each draft joins that language's
  words for the fit and for the plate. The values are the pickers' own words (`editor.backdropNone`,
  `editor.bdWhisper` …, `editor.plateFitFill`, `editor.plateFitWhole`). Cancel is `set.cancel`, Undo is `chop.undo`,
  and a complete Undo says `chop.undone`.
- `everych.failed` follows each language's `proof.failed` ("… The error was: {error}").

Points worth a look when you read them:

- `everych.on` / `everych.off` stand after "This chapter:" for the drop cap and the lead-in. **es**, **fr**, **it**, **pt**
  use the masculine form (Activado, Activé, Attivato, Ativado), as for "the setting"; the drop cap is feminine in
  French and Spanish (la lettrine, la letra capital), so a neutral pair may read better there. **de** "Ein / Aus",
  **nl** "Aan / Uit", **ru** "Вкл. / Выкл.", **ja** "オン / オフ", **zh-Hans** "开 / 关".
- **tr** uses "bölüm" for both a chapter and a section, as the 1.0 pack does, so `everych.scope` reads "Tüm bölümler,
  kısım ayırıcıları dışında kitabın gövdesindeki her bölümdür".
- **de** `everych.scope` names the front and back matter by the sidebar's own group names there ("Frontmatter", "Anhang").
- **nl** `everych.scope` says "Het voormateriaal en de secties achterin" (the sidebar's group is "Achterin").
- **ja** and **zh-Hans** put the total before the count ("{total} 章中 {n} 章", "{total} 章中的 {n} 章").
- `everych.platePair` is the one sentence about print: a plate faces its chapter's opening page, so the plate and the
  copied backdrop are side by side. If the English changes, all 12 change.
- `everych.doneItem` ("{setting}: {n}") is joined with " · " into `everych.done`'s `{list}`; **fr** keeps its space
  before the colon, **ja** and **zh-Hans** use the full-width colon.

### `everych.open`

- **en** (source): Use on every chapter…
- **es** Español: `Usar en todos los capítulos…`
- **fr** Français: `Appliquer à tous les chapitres…`
- **de** Deutsch: `Für alle Kapitel übernehmen…`
- **it** Italiano: `Usa in tutti i capitoli…`
- **pt** Português: `Usar em todos os capítulos…`
- **nl** Nederlands: `Gebruiken voor elk hoofdstuk…`
- **pl** Polski: `Użyj we wszystkich rozdziałach…`
- **ru** Русский: `Применить ко всем главам…`
- **tr** Türkçe: `Tüm bölümlerde kullan…`
- **ar** العربية: `استخدام في كل الفصول…`
- **ja** 日本語: `すべての章に使う…`
- **zh-Hans** 简体中文: `用于所有章节…`
- **hi** हिन्दी: `हर अध्याय पर लागू करें…`
- **mr** मराठी: `प्रत्येक प्रकरणाला लावा…`

### `everych.title`

- **en** (source): Use this chapter's settings on every chapter
- **es** Español: `Usar los ajustes de este capítulo en todos los capítulos`
- **fr** Français: `Appliquer les réglages de ce chapitre à tous les chapitres`
- **de** Deutsch: `Einstellungen dieses Kapitels für alle Kapitel übernehmen`
- **it** Italiano: `Usa le impostazioni di questo capitolo in tutti i capitoli`
- **pt** Português: `Usar as definições deste capítulo em todos os capítulos`
- **nl** Nederlands: `De instellingen van dit hoofdstuk voor elk hoofdstuk gebruiken`
- **pl** Polski: `Użyj ustawień tego rozdziału we wszystkich rozdziałach`
- **ru** Русский: `Применить настройки этой главы ко всем главам`
- **tr** Türkçe: `Bu bölümün ayarlarını tüm bölümlerde kullan`
- **ar** العربية: `استخدام إعدادات هذا الفصل في كل الفصول`
- **ja** 日本語: `この章の設定をすべての章に使う`
- **zh-Hans** 简体中文: `把本章的设置用于所有章节`
- **hi** हिन्दी: `इस अध्याय की सेटिंग्स हर अध्याय पर लागू करें`
- **mr** मराठी: `या प्रकरणाची सेटिंग्ज प्रत्येक प्रकरणाला लावा`

### `everych.scope`

- **en** (source): Every chapter means every section in the body of the book except Part dividers. Chapters not included in the export are changed too. Front and back matter are not changed.
- **es** Español: `Todos los capítulos son todas las secciones del cuerpo del libro, salvo los separadores de parte. Los capítulos no incluidos en la exportación también cambian. Las páginas iniciales y finales no cambian.`
- **fr** Français: `Tous les chapitres, c'est-à-dire toutes les sections du corps du livre, sauf les séparateurs de partie. Les chapitres non inclus dans l'export sont modifiés eux aussi. Les pages liminaires et finales ne sont pas modifiées.`
- **de** Deutsch: `Alle Kapitel heißt: jeder Abschnitt im Hauptteil des Buchs außer den Teil-Trennern. Kapitel, die nicht in den Export aufgenommen sind, werden ebenfalls geändert. Frontmatter und Anhang werden nicht geändert.`
- **it** Italiano: `Tutti i capitoli significa tutte le sezioni del corpo del libro, tranne i divisori di parte. Cambiano anche i capitoli non inclusi nell'esportazione. Le pagine iniziali e finali non cambiano.`
- **pt** Português: `Todos os capítulos são todas as secções do corpo do livro, exceto os divisores de parte. Os capítulos não incluídos na exportação também são alterados. As páginas iniciais e finais não são alteradas.`
- **nl** Nederlands: `Elk hoofdstuk betekent: elke sectie in de hoofdtekst van het boek, behalve deelscheidingen. Hoofdstukken die niet in de export zijn opgenomen, worden ook gewijzigd. Het voormateriaal en de secties achterin worden niet gewijzigd.`
- **pl** Polski: `Wszystkie rozdziały to każda sekcja w treści głównej książki oprócz separatorów części. Rozdziały nieuwzględnione w eksporcie też się zmieniają. Materiały wstępne i końcowe się nie zmieniają.`
- **ru** Русский: `Все главы — это все разделы основного текста книги, кроме разделителей частей. Главы, не включённые в экспорт, тоже изменяются. Начальные и заключительные страницы не изменяются.`
- **tr** Türkçe: `Tüm bölümler, kısım ayırıcıları dışında kitabın gövdesindeki her bölümdür. Dışa aktarıma dahil edilmeyen bölümler de değişir. Ön ve arka sayfalar değişmez.`
- **ar** العربية: `كل الفصول تعني كل قسم في متن الكتاب ما عدا فواصل الأجزاء. الفصول غير المضمّنة في التصدير تتغيّر أيضًا. الصفحات الأولى والأخيرة لا تتغيّر.`
- **ja** 日本語: `「すべての章」とは、本文にあるセクションのうち、部の区切りを除くすべてです。書き出しに含めていない章も変更されます。前付けと後付けは変更されません。`
- **zh-Hans** 简体中文: `“所有章节”指正文中的每一节，部分隔页除外。未包含在导出中的章节也会更改。前置页和后置页不会更改。`
- **hi** हिन्दी: `हर अध्याय का मतलब है किताब के मुख्य हिस्से का हर सेक्शन, भाग-विभाजकों को छोड़कर। जो अध्याय एक्सपोर्ट में शामिल नहीं हैं, वे भी बदलेंगे। शुरुआती पन्ने और आखिरी पन्ने नहीं बदलेंगे।`
- **mr** मराठी: `प्रत्येक प्रकरण म्हणजे पुस्तकाच्या मुख्य भागातील भाग-विभाजक सोडून प्रत्येक विभाग. एक्सपोर्टमध्ये समाविष्ट नसलेली प्रकरणेही बदलतात. सुरुवातीची पाने आणि शेवटची पाने बदलत नाहीत.`

### `everych.pick`

- **en** (source): Settings to copy from this chapter
- **es** Español: `Ajustes que se copian de este capítulo`
- **fr** Français: `Réglages à copier depuis ce chapitre`
- **de** Deutsch: `Einstellungen, die aus diesem Kapitel kopiert werden`
- **it** Italiano: `Impostazioni da copiare da questo capitolo`
- **pt** Português: `Definições a copiar deste capítulo`
- **nl** Nederlands: `Instellingen die uit dit hoofdstuk worden gekopieerd`
- **pl** Polski: `Ustawienia kopiowane z tego rozdziału`
- **ru** Русский: `Настройки, которые копируются из этой главы`
- **tr** Türkçe: `Bu bölümden kopyalanacak ayarlar`
- **ar** العربية: `الإعدادات التي تُنسخ من هذا الفصل`
- **ja** 日本語: `この章からコピーする設定`
- **zh-Hans** 简体中文: `从本章复制的设置`
- **hi** हिन्दी: `इस अध्याय से कॉपी करने वाली सेटिंग्स`
- **mr** मराठी: `या प्रकरणातून कॉपी करायची सेटिंग्ज`

### `everych.here`

- **en** (source): This chapter: {value}
- **es** Español: `Este capítulo: {value}`
- **fr** Français: `Ce chapitre : {value}`
- **de** Deutsch: `Dieses Kapitel: {value}`
- **it** Italiano: `Questo capitolo: {value}`
- **pt** Português: `Este capítulo: {value}`
- **nl** Nederlands: `Dit hoofdstuk: {value}`
- **pl** Polski: `Ten rozdział: {value}`
- **ru** Русский: `Эта глава: {value}`
- **tr** Türkçe: `Bu bölüm: {value}`
- **ar** العربية: `هذا الفصل: {value}`
- **ja** 日本語: `この章：{value}`
- **zh-Hans** 简体中文: `本章：{value}`
- **hi** हिन्दी: `यह अध्याय: {value}`
- **mr** मराठी: `हे प्रकरण: {value}`

### `everych.count`

- **en** (source): Other chapters that would change: {n} of {total}
- **es** Español: `Otros capítulos que cambiarían: {n} de {total}`
- **fr** Français: `Autres chapitres qui changeraient : {n} sur {total}`
- **de** Deutsch: `Andere Kapitel, die sich ändern würden: {n} von {total}`
- **it** Italiano: `Altri capitoli che cambierebbero: {n} su {total}`
- **pt** Português: `Outros capítulos que mudariam: {n} de {total}`
- **nl** Nederlands: `Andere hoofdstukken die zouden veranderen: {n} van {total}`
- **pl** Polski: `Inne rozdziały, które by się zmieniły: {n} z {total}`
- **ru** Русский: `Другие главы, которые изменятся: {n} из {total}`
- **tr** Türkçe: `Değişecek diğer bölümler: {n} / {total}`
- **ar** العربية: `الفصول الأخرى التي ستتغيّر: {n} من {total}`
- **ja** 日本語: `変更されるほかの章：{total} 章中 {n} 章`
- **zh-Hans** 简体中文: `将更改的其他章节：{total} 章中的 {n} 章`
- **hi** हिन्दी: `बाकी अध्याय जो बदलेंगे: {total} में से {n}`
- **mr** मराठी: `बदलतील अशी इतर प्रकरणे: {total} पैकी {n}`

### `everych.same`

- **en** (source): Every other chapter already has this.
- **es** Español: `Todos los demás capítulos ya lo tienen así.`
- **fr** Français: `Tous les autres chapitres ont déjà ce réglage.`
- **de** Deutsch: `Alle anderen Kapitel haben das bereits.`
- **it** Italiano: `Tutti gli altri capitoli sono già così.`
- **pt** Português: `Todos os outros capítulos já estão assim.`
- **nl** Nederlands: `Elk ander hoofdstuk heeft dit al.`
- **pl** Polski: `Wszystkie pozostałe rozdziały już to mają.`
- **ru** Русский: `Во всех остальных главах уже так.`
- **tr** Türkçe: `Diğer bütün bölümlerde zaten böyle.`
- **ar** العربية: `كل الفصول الأخرى على هذا الإعداد بالفعل.`
- **ja** 日本語: `ほかの章はすべて、すでにこの設定です。`
- **zh-Hans** 简体中文: `其他章节都已是这个设置。`
- **hi** हिन्दी: `बाकी हर अध्याय में यह पहले से है।`
- **mr** मराठी: `इतर प्रत्येक प्रकरणात हे आधीच आहे.`

### `everych.plateCount`

- **en** (source): Other chapters with a plate that would change: {n} of {total}
- **es** Español: `Otros capítulos con lámina que cambiarían: {n} de {total}`
- **fr** Français: `Autres chapitres avec une planche qui changeraient : {n} sur {total}`
- **de** Deutsch: `Andere Kapitel mit Tafel, die sich ändern würden: {n} von {total}`
- **it** Italiano: `Altri capitoli con una tavola che cambierebbero: {n} su {total}`
- **pt** Português: `Outros capítulos com gravura que mudariam: {n} de {total}`
- **nl** Nederlands: `Andere hoofdstukken met een plaat die zouden veranderen: {n} van {total}`
- **pl** Polski: `Inne rozdziały z planszą, które by się zmieniły: {n} z {total}`
- **ru** Русский: `Другие главы с вклейкой, которые изменятся: {n} из {total}`
- **tr** Türkçe: `Levhası olup değişecek diğer bölümler: {n} / {total}`
- **ar** العربية: `الفصول الأخرى ذات اللوحة التي ستتغيّر: {n} من {total}`
- **ja** 日本語: `変更される、口絵のあるほかの章：{total} 章中 {n} 章`
- **zh-Hans** 简体中文: `将更改的其他带插图章节：{total} 章中的 {n} 章`
- **hi** हिन्दी: `चित्र-पेज वाले बाकी अध्याय जो बदलेंगे: {total} में से {n}`
- **mr** मराठी: `चित्रपान असलेली, बदलतील अशी इतर प्रकरणे: {total} पैकी {n}`

### `everych.plateSame`

- **en** (source): Every other chapter with a plate already has this.
- **es** Español: `Todos los demás capítulos con lámina ya lo tienen así.`
- **fr** Français: `Tous les autres chapitres avec une planche ont déjà ce réglage.`
- **de** Deutsch: `Alle anderen Kapitel mit Tafel haben das bereits.`
- **it** Italiano: `Tutti gli altri capitoli con una tavola sono già così.`
- **pt** Português: `Todos os outros capítulos com gravura já estão assim.`
- **nl** Nederlands: `Elk ander hoofdstuk met een plaat heeft dit al.`
- **pl** Polski: `Wszystkie pozostałe rozdziały z planszą już to mają.`
- **ru** Русский: `Во всех остальных главах с вклейкой уже так.`
- **tr** Türkçe: `Levhası olan diğer bütün bölümlerde zaten böyle.`
- **ar** العربية: `كل الفصول الأخرى ذات اللوحة على هذا الإعداد بالفعل.`
- **ja** 日本語: `口絵のあるほかの章はすべて、すでにこの設定です。`
- **zh-Hans** 简体中文: `其他带插图的章节都已是这个设置。`
- **hi** हिन्दी: `चित्र-पेज वाले बाकी हर अध्याय में यह पहले से है।`
- **mr** मराठी: `चित्रपान असलेल्या इतर प्रत्येक प्रकरणात हे आधीच आहे.`

### `everych.plateNone`

- **en** (source): No other chapter has a plate.
- **es** Español: `Ningún otro capítulo tiene lámina.`
- **fr** Français: `Aucun autre chapitre n'a de planche.`
- **de** Deutsch: `Kein anderes Kapitel hat eine Tafel.`
- **it** Italiano: `Nessun altro capitolo ha una tavola.`
- **pt** Português: `Nenhum outro capítulo tem gravura.`
- **nl** Nederlands: `Geen ander hoofdstuk heeft een plaat.`
- **pl** Polski: `Żaden inny rozdział nie ma planszy.`
- **ru** Русский: `Ни в одной другой главе нет вклейки.`
- **tr** Türkçe: `Başka hiçbir bölümde levha yok.`
- **ar** العربية: `لا يوجد فصل آخر له لوحة.`
- **ja** 日本語: `口絵のある章はほかにありません。`
- **zh-Hans** 简体中文: `没有其他章节带有卷首插图。`
- **hi** हिन्दी: `किसी और अध्याय में चित्र-पेज नहीं है।`
- **mr** मराठी: `इतर कोणत्याही प्रकरणाला चित्रपान नाही.`

### `everych.platePair`

- **en** (source): Chapters with an opening plate that would get this backdrop: {n}. In print a plate faces its chapter's opening page, so the plate and the backdrop are side by side.
- **es** Español: `Capítulos con lámina de apertura que recibirían este fondo: {n}. En la impresión, la lámina queda frente a la página de apertura de su capítulo, así que la lámina y el fondo quedan uno junto al otro.`
- **fr** Français: `Chapitres avec une planche d'ouverture qui recevraient cet arrière-plan : {n}. À l'impression, la planche fait face à la page d'ouverture de son chapitre : la planche et l'arrière-plan sont donc côte à côte.`
- **de** Deutsch: `Kapitel mit Eröffnungstafel, die diesen Hintergrund bekämen: {n}. Im Druck steht die Tafel der Eröffnungsseite ihres Kapitels gegenüber, Tafel und Hintergrund stehen also nebeneinander.`
- **it** Italiano: `Capitoli con una tavola di apertura che riceverebbero questo sfondo: {n}. In stampa la tavola sta di fronte alla pagina di apertura del suo capitolo, quindi la tavola e lo sfondo sono affiancati.`
- **pt** Português: `Capítulos com gravura de abertura que receberiam este fundo: {n}. Na impressão, a gravura fica de frente para a página de abertura do seu capítulo, por isso a gravura e o fundo ficam lado a lado.`
- **nl** Nederlands: `Hoofdstukken met een openingsplaat die deze achtergrond zouden krijgen: {n}. In druk staat de plaat tegenover de openingspagina van het hoofdstuk, dus de plaat en de achtergrond staan naast elkaar.`
- **pl** Polski: `Rozdziały z planszą otwierającą, które dostałyby to tło: {n}. W druku plansza leży naprzeciw strony otwierającej swój rozdział, więc plansza i tło znajdą się obok siebie.`
- **ru** Русский: `Главы со вступительной вклейкой, которые получат этот фон: {n}. В печати вклейка стоит напротив первой страницы своей главы, поэтому вклейка и фон окажутся рядом.`
- **tr** Türkçe: `Açılış levhası olup bu arka planı alacak bölümler: {n}. Baskıda levha, bölümünün açılış sayfasının karşısında durur; yani levha ile arka plan yan yana gelir.`
- **ar** العربية: `الفصول ذات لوحة الافتتاح التي ستحصل على هذه الخلفية: {n}. في الطباعة تقابل اللوحةُ صفحةَ افتتاح فصلها، فتكون اللوحة والخلفية متجاورتين.`
- **ja** 日本語: `この背景が付くことになる、口絵のある章：{n} 章。印刷では口絵はその章の最初のページと向かい合うので、口絵と背景が隣り合います。`
- **zh-Hans** 简体中文: `将获得这个背景且带有卷首插图的章节：{n} 章。印刷时，插图与该章的开篇页相对，因此插图和背景会并排出现。`
- **hi** हिन्दी: `शुरुआती चित्र-पेज वाले अध्याय जिन्हें यह पृष्ठभूमि मिलेगी: {n}। प्रिंट में चित्र-पेज अपने अध्याय के पहले पेज के सामने होता है, इसलिए चित्र-पेज और पृष्ठभूमि आमने-सामने रहते हैं।`
- **mr** मराठी: `सुरुवातीचे चित्रपान असलेली, ही पार्श्वभूमी मिळणारी प्रकरणे: {n}. प्रिंटमध्ये चित्रपान त्याच्या प्रकरणाच्या सुरुवातीच्या पानासमोर असते, म्हणून चित्रपान आणि पार्श्वभूमी शेजारी शेजारी येतात.`

### `everych.alone`

- **en** (source): This book has no other chapter.
- **es** Español: `Este libro no tiene ningún otro capítulo.`
- **fr** Français: `Ce livre n'a pas d'autre chapitre.`
- **de** Deutsch: `Dieses Buch hat kein anderes Kapitel.`
- **it** Italiano: `Questo libro non ha altri capitoli.`
- **pt** Português: `Este livro não tem mais nenhum capítulo.`
- **nl** Nederlands: `Dit boek heeft geen ander hoofdstuk.`
- **pl** Polski: `Ta książka nie ma innego rozdziału.`
- **ru** Русский: `В этой книге нет других глав.`
- **tr** Türkçe: `Bu kitapta başka bölüm yok.`
- **ar** العربية: `لا يوجد في هذا الكتاب فصل آخر.`
- **ja** 日本語: `この本にほかの章はありません。`
- **zh-Hans** 简体中文: `这本书没有其他章节。`
- **hi** हिन्दी: `इस किताब में कोई और अध्याय नहीं है।`
- **mr** मराठी: `या पुस्तकात दुसरे कोणतेही प्रकरण नाही.`

### `everych.replace`

- **en** (source): A chapter that changes loses the setting it has now. Only the ticked settings are copied; no text is changed.
- **es** Español: `Un capítulo que cambia pierde el ajuste que tiene ahora. Solo se copian los ajustes marcados; no se cambia ningún texto.`
- **fr** Français: `Un chapitre qui change perd le réglage qu'il a maintenant. Seuls les réglages cochés sont copiés ; aucun texte n'est modifié.`
- **de** Deutsch: `Ein Kapitel, das sich ändert, verliert die Einstellung, die es jetzt hat. Nur die angekreuzten Einstellungen werden kopiert; kein Text wird geändert.`
- **it** Italiano: `Un capitolo che cambia perde l'impostazione che ha ora. Si copiano solo le impostazioni spuntate; nessun testo viene modificato.`
- **pt** Português: `Um capítulo que muda perde a definição que tem agora. Só são copiadas as definições assinaladas; nenhum texto é alterado.`
- **nl** Nederlands: `Een hoofdstuk dat verandert, verliest de instelling die het nu heeft. Alleen de aangevinkte instellingen worden gekopieerd; er wordt geen tekst gewijzigd.`
- **pl** Polski: `Rozdział, który się zmienia, traci ustawienie, które ma teraz. Kopiowane są tylko zaznaczone ustawienia; żaden tekst się nie zmienia.`
- **ru** Русский: `Глава, которая изменяется, теряет настройку, которая у неё сейчас. Копируются только отмеченные настройки; текст не изменяется.`
- **tr** Türkçe: `Değişen bir bölüm şu anki ayarını kaybeder. Yalnızca işaretlenen ayarlar kopyalanır; hiçbir metin değişmez.`
- **ar** العربية: `الفصل الذي يتغيّر يفقد إعداده الحالي. لا تُنسخ إلا الإعدادات المحدَّدة؛ ولا يتغيّر أي نص.`
- **ja** 日本語: `変更される章は、いまの設定を失います。コピーされるのはチェックを入れた設定だけで、本文は変更されません。`
- **zh-Hans** 简体中文: `被更改的章节会失去它现在的设置。只复制勾选的设置；不更改任何文字。`
- **hi** हिन्दी: `जो अध्याय बदलेगा, उसकी अभी की सेटिंग चली जाएगी। सिर्फ़ टिक की गई सेटिंग्स कॉपी होंगी; कोई टेक्स्ट नहीं बदलेगा।`
- **mr** मराठी: `जे प्रकरण बदलेल त्याचे आत्ताचे सेटिंग जाईल. फक्त खूण केलेली सेटिंग्ज कॉपी होतात; कोणताही मजकूर बदलत नाही.`

### `everych.back`

- **en** (source): Undo is offered in the message that follows, for a few seconds. A snapshot of the book as it is now is also saved in History first, named “{snap}”; restoring from a snapshot also brings back the text as it was then.
- **es** Español: `El mensaje que aparece después ofrece Deshacer durante unos segundos. Antes se guarda además en el Historial una instantánea del libro tal como está ahora, llamada «{snap}»; restaurar desde una instantánea también devuelve el texto tal como estaba entonces.`
- **fr** Français: `Le message qui suit propose Annuler pendant quelques secondes. Un instantané du livre tel qu'il est maintenant est aussi enregistré d'abord dans l'Historique, sous le nom « {snap} » ; restaurer depuis un instantané ramène aussi le texte tel qu'il était alors.`
- **de** Deutsch: `Die Meldung danach bietet einige Sekunden lang Rückgängig an. Außerdem wird zuerst ein Schnappschuss des Buchs in seinem jetzigen Stand im Verlauf gespeichert, unter dem Namen „{snap}“; beim Wiederherstellen aus einem Schnappschuss kommt auch der Text so zurück, wie er damals war.`
- **it** Italiano: `Il messaggio che segue offre Annulla per alcuni secondi. Prima viene anche salvata nella Cronologia un'istantanea del libro com'è ora, con il nome «{snap}»; ripristinare da un'istantanea riporta anche il testo com'era allora.`
- **pt** Português: `A mensagem que se segue oferece Anular durante alguns segundos. Antes disso é também guardado no Histórico um instantâneo do livro como está agora, com o nome «{snap}»; restaurar a partir de um instantâneo traz também de volta o texto como estava então.`
- **nl** Nederlands: `De melding die volgt biedt enkele seconden Ongedaan maken aan. Daarvóór wordt ook een momentopname van het boek zoals het nu is in Geschiedenis bewaard, met de naam ‘{snap}’; herstellen vanuit een momentopname brengt ook de tekst terug zoals die toen was.`
- **pl** Polski: `Komunikat, który pojawi się potem, przez kilka sekund oferuje Cofnij. Wcześniej w Historii zapisywana jest też migawka książki w obecnym stanie, o nazwie „{snap}”; przywrócenie z migawki przywraca także tekst taki, jaki był wtedy.`
- **ru** Русский: `Сообщение, которое появится после этого, несколько секунд предлагает «Отменить». Кроме того, сначала в Истории сохраняется снимок книги в её нынешнем виде под названием «{snap}»; восстановление из снимка возвращает и текст таким, каким он был тогда.`
- **tr** Türkçe: `Ardından çıkan ileti birkaç saniye boyunca Geri al seçeneğini sunar. Ayrıca önce kitabın şimdiki hâlinin bir anlık görüntüsü “{snap}” adıyla Geçmiş’e kaydedilir; bir anlık görüntüden geri yüklemek metni de o zamanki hâline döndürür.`
- **ar** العربية: `الرسالة التي تظهر بعد ذلك تعرض «تراجع» لبضع ثوانٍ. وتُحفظ أولًا في السجلّ لقطة من الكتاب كما هو الآن باسم «{snap}»؛ والاستعادة من لقطة تعيد النص أيضًا كما كان حينها.`
- **ja** 日本語: `このあと表示されるメッセージで、数秒のあいだ「元に戻す」を選べます。また、先に現在の本のスナップショットが「{snap}」という名前で履歴に保存されます。スナップショットから復元すると、本文もそのときの状態に戻ります。`
- **zh-Hans** 简体中文: `随后出现的消息会在几秒钟内提供“撤销”。此外，会先把现在的书保存为历史记录中的一份快照，名为“{snap}”；从快照恢复时，文字也会回到当时的样子。`
- **hi** हिन्दी: `इसके बाद आने वाले मैसेज में कुछ सेकंड के लिए पहले जैसा करने का विकल्प मिलेगा। किताब अभी जैसी है, उसका एक स्नैपशॉट भी पहले इतिहास में “{snap}” नाम से सेव होता है; स्नैपशॉट से वापस लाने पर टेक्स्ट भी तब जैसा था वैसा लौट आता है।`
- **mr** मराठी: `पुढच्या संदेशात काही सेकंदांसाठी पूर्ववत करण्याचा पर्याय मिळेल. त्याआधी पुस्तक आत्ता जसे आहे त्याचा स्नॅपशॉटही इतिहासात “{snap}” या नावाने सेव्ह होतो; स्नॅपशॉटमधून परत आणल्यास तेव्हाचा मजकूरही परत येतो.`

### `everych.apply`

- **en** (source): Use on every chapter
- **es** Español: `Usar en todos los capítulos`
- **fr** Français: `Appliquer à tous les chapitres`
- **de** Deutsch: `Für alle Kapitel übernehmen`
- **it** Italiano: `Usa in tutti i capitoli`
- **pt** Português: `Usar em todos os capítulos`
- **nl** Nederlands: `Gebruiken voor elk hoofdstuk`
- **pl** Polski: `Użyj we wszystkich rozdziałach`
- **ru** Русский: `Применить ко всем главам`
- **tr** Türkçe: `Tüm bölümlerde kullan`
- **ar** العربية: `استخدام في كل الفصول`
- **ja** 日本語: `すべての章に使う`
- **zh-Hans** 简体中文: `用于所有章节`
- **hi** हिन्दी: `हर अध्याय पर लागू करें`
- **mr** मराठी: `प्रत्येक प्रकरणाला लावा`

### `everych.on`

- **en** (source): On
- **es** Español: `Activado`
- **fr** Français: `Activé`
- **de** Deutsch: `Ein`
- **it** Italiano: `Attivato`
- **pt** Português: `Ativado`
- **nl** Nederlands: `Aan`
- **pl** Polski: `Włączone`
- **ru** Русский: `Вкл.`
- **tr** Türkçe: `Açık`
- **ar** العربية: `مفعَّل`
- **ja** 日本語: `オン`
- **zh-Hans** 简体中文: `开`
- **hi** हिन्दी: `चालू`
- **mr** मराठी: `चालू`

### `everych.off`

- **en** (source): Off
- **es** Español: `Desactivado`
- **fr** Français: `Désactivé`
- **de** Deutsch: `Aus`
- **it** Italiano: `Disattivato`
- **pt** Português: `Desativado`
- **nl** Nederlands: `Uit`
- **pl** Polski: `Wyłączone`
- **ru** Русский: `Выкл.`
- **tr** Türkçe: `Kapalı`
- **ar** العربية: `معطَّل`
- **ja** 日本語: `オフ`
- **zh-Hans** 简体中文: `关`
- **hi** हिन्दी: `बंद`
- **mr** मराठी: `बंद`

### `everych.plateFit`

- **en** (source): Plate fit
- **es** Español: `Ajuste de la lámina`
- **fr** Français: `Cadrage de la planche`
- **de** Deutsch: `Einpassung der Tafel`
- **it** Italiano: `Adattamento della tavola`
- **pt** Português: `Ajuste da gravura`
- **nl** Nederlands: `Passing van de plaat`
- **pl** Polski: `Dopasowanie planszy`
- **ru** Русский: `Размещение вклейки`
- **tr** Türkçe: `Levhanın sığdırılması`
- **ar** العربية: `ملاءمة اللوحة`
- **ja** 日本語: `口絵の収め方`
- **zh-Hans** 简体中文: `插图的适应方式`
- **hi** हिन्दी: `चित्र-पेज का फ़िट`
- **mr** मराठी: `चित्रपानाची मांडणी`

### `everych.done`

- **en** (source): Other chapters changed. {list}
- **es** Español: `Otros capítulos cambiados. {list}`
- **fr** Français: `Autres chapitres modifiés. {list}`
- **de** Deutsch: `Andere Kapitel geändert. {list}`
- **it** Italiano: `Altri capitoli modificati. {list}`
- **pt** Português: `Outros capítulos alterados. {list}`
- **nl** Nederlands: `Andere hoofdstukken gewijzigd. {list}`
- **pl** Polski: `Inne rozdziały zmienione. {list}`
- **ru** Русский: `Другие главы изменены. {list}`
- **tr** Türkçe: `Diğer bölümler değiştirildi. {list}`
- **ar** العربية: `تغيّرت فصول أخرى. {list}`
- **ja** 日本語: `ほかの章を変更しました。{list}`
- **zh-Hans** 简体中文: `已更改其他章节。{list}`
- **hi** हिन्दी: `बाकी अध्याय बदल दिए गए। {list}`
- **mr** मराठी: `इतर प्रकरणे बदलली. {list}`

### `everych.doneItem`

- **en** (source): {setting}: {n}
- **es** Español: `{setting}: {n}`
- **fr** Français: `{setting} : {n}`
- **de** Deutsch: `{setting}: {n}`
- **it** Italiano: `{setting}: {n}`
- **pt** Português: `{setting}: {n}`
- **nl** Nederlands: `{setting}: {n}`
- **pl** Polski: `{setting}: {n}`
- **ru** Русский: `{setting}: {n}`
- **tr** Türkçe: `{setting}: {n}`
- **ar** العربية: `{setting}: {n}`
- **ja** 日本語: `{setting}：{n}`
- **zh-Hans** 简体中文: `{setting}：{n}`
- **hi** हिन्दी: `{setting}: {n}`
- **mr** मराठी: `{setting}: {n}`

### `everych.nothing`

- **en** (source): Every other chapter already had these settings. Nothing was changed.
- **es** Español: `Todos los demás capítulos ya tenían estos ajustes. No se cambió nada.`
- **fr** Français: `Tous les autres chapitres avaient déjà ces réglages. Rien n'a été modifié.`
- **de** Deutsch: `Alle anderen Kapitel hatten diese Einstellungen bereits. Nichts wurde geändert.`
- **it** Italiano: `Tutti gli altri capitoli avevano già queste impostazioni. Non è stato modificato nulla.`
- **pt** Português: `Todos os outros capítulos já tinham estas definições. Nada foi alterado.`
- **nl** Nederlands: `Elk ander hoofdstuk had deze instellingen al. Er is niets gewijzigd.`
- **pl** Polski: `Wszystkie pozostałe rozdziały miały już te ustawienia. Nic nie zostało zmienione.`
- **ru** Русский: `Во всех остальных главах уже были эти настройки. Ничего не изменено.`
- **tr** Türkçe: `Diğer bütün bölümlerde bu ayarlar zaten vardı. Hiçbir şey değiştirilmedi.`
- **ar** العربية: `كل الفصول الأخرى كانت على هذه الإعدادات بالفعل. لم يتغيّر شيء.`
- **ja** 日本語: `ほかの章はすべて、すでにこの設定でした。何も変更していません。`
- **zh-Hans** 简体中文: `其他章节都已是这些设置。没有任何更改。`
- **hi** हिन्दी: `बाकी हर अध्याय में ये सेटिंग्स पहले से थीं। कुछ भी नहीं बदला गया।`
- **mr** मराठी: `इतर प्रत्येक प्रकरणात ही सेटिंग्ज आधीच होती. काहीही बदलले नाही.`

### `everych.failed`

- **en** (source): The settings could not be copied. Nothing was changed. The error was: {error}
- **es** Español: `No se pudieron copiar los ajustes. No se cambió nada. El error fue: {error}`
- **fr** Français: `Les réglages n'ont pas pu être copiés. Rien n'a été modifié. L'erreur était : {error}`
- **de** Deutsch: `Die Einstellungen konnten nicht kopiert werden. Nichts wurde geändert. Der Fehler war: {error}`
- **it** Italiano: `Non è stato possibile copiare le impostazioni. Non è stato modificato nulla. L'errore era: {error}`
- **pt** Português: `Não foi possível copiar as definições. Nada foi alterado. O erro foi: {error}`
- **nl** Nederlands: `De instellingen konden niet worden gekopieerd. Er is niets gewijzigd. De fout was: {error}`
- **pl** Polski: `Nie udało się skopiować ustawień. Nic nie zostało zmienione. Błąd: {error}`
- **ru** Русский: `Не удалось скопировать настройки. Ничего не изменено. Ошибка: {error}`
- **tr** Türkçe: `Ayarlar kopyalanamadı. Hiçbir şey değiştirilmedi. Hata şuydu: {error}`
- **ar** العربية: `تعذّر نسخ الإعدادات. لم يتغيّر شيء. الخطأ: {error}`
- **ja** 日本語: `設定をコピーできませんでした。何も変更していません。エラー：{error}`
- **zh-Hans** 简体中文: `无法复制这些设置。没有任何更改。错误：{error}`
- **hi** हिन्दी: `सेटिंग्स कॉपी नहीं हो सकीं। कुछ भी नहीं बदला गया। गड़बड़ी यह थी: {error}`
- **mr** मराठी: `सेटिंग्ज कॉपी करता आली नाहीत. काहीही बदलले नाही. त्रुटी अशी होती: {error}`

### `everych.undonePart`

- **en** (source): Undone, except chapters changed again since: {n}. They are left as they are, and the snapshot “{snap}” in History still holds the earlier settings.
- **es** Español: `Deshecho, salvo los capítulos que volvieron a cambiar desde entonces: {n}. Se dejan como están, y la instantánea «{snap}» del Historial conserva los ajustes anteriores.`
- **fr** Français: `Annulé, sauf pour les chapitres modifiés de nouveau depuis : {n}. Ils sont laissés tels quels, et l'instantané « {snap} » de l'Historique garde les réglages précédents.`
- **de** Deutsch: `Rückgängig gemacht, außer bei Kapiteln, die seitdem erneut geändert wurden: {n}. Sie bleiben, wie sie sind, und der Schnappschuss „{snap}“ im Verlauf enthält noch die früheren Einstellungen.`
- **it** Italiano: `Annullato, tranne che per i capitoli modificati di nuovo nel frattempo: {n}. Restano come sono, e l'istantanea «{snap}» nella Cronologia conserva le impostazioni precedenti.`
- **pt** Português: `Anulado, exceto nos capítulos alterados de novo entretanto: {n}. Ficam como estão, e o instantâneo «{snap}» no Histórico ainda guarda as definições anteriores.`
- **nl** Nederlands: `Ongedaan gemaakt, behalve bij hoofdstukken die sindsdien opnieuw zijn gewijzigd: {n}. Die blijven zoals ze zijn, en de momentopname ‘{snap}’ in Geschiedenis bewaart nog de eerdere instellingen.`
- **pl** Polski: `Cofnięto, z wyjątkiem rozdziałów zmienionych ponownie od tego czasu: {n}. Zostają bez zmian, a migawka „{snap}” w Historii nadal przechowuje wcześniejsze ustawienia.`
- **ru** Русский: `Отменено, кроме глав, которые с тех пор изменились снова: {n}. Они оставлены как есть, а снимок «{snap}» в Истории по-прежнему хранит прежние настройки.`
- **tr** Türkçe: `Geri alındı; o zamandan beri yeniden değiştirilen bölümler hariç: {n}. Onlar olduğu gibi bırakıldı ve Geçmiş’teki “{snap}” anlık görüntüsü önceki ayarları hâlâ saklıyor.`
- **ar** العربية: `تم التراجع، ما عدا الفصول التي تغيّرت مجددًا منذ ذلك الحين: {n}. تُركت كما هي، وما زالت اللقطة «{snap}» في السجلّ تحفظ الإعدادات السابقة.`
- **ja** 日本語: `元に戻しました。ただし、その後さらに変更された章（{n} 章）はそのままにしました。履歴のスナップショット「{snap}」に以前の設定が残っています。`
- **zh-Hans** 简体中文: `已撤销，但此后又有改动的章节除外：{n} 章。它们保持原样，历史记录中的快照“{snap}”仍保存着之前的设置。`
- **hi** हिन्दी: `पहले जैसा कर दिया गया, सिवाय उन अध्यायों के जो इसके बाद फिर बदले गए: {n}। उन्हें जैसा है वैसा छोड़ दिया गया है, और इतिहास में स्नैपशॉट “{snap}” में पुरानी सेटिंग्स अब भी हैं।`
- **mr** मराठी: `पूर्ववत केले, फक्त त्यानंतर पुन्हा बदललेली प्रकरणे सोडून: {n}. ती आहेत तशीच ठेवली आहेत, आणि इतिहासातील “{snap}” या स्नॅपशॉटमध्ये आधीची सेटिंग्ज अजून आहेत.`

### The three keys about poems

Added the same day, once Poem Mode was on main. A poem takes no drop cap and no lead-in, so those two rows are not
offered from a poem and never change one. When a poem is left out, the row's count line uses these three keys in
place of `everych.count` and `everych.same`. Each draft is that language's `everych.count` with one sentence after
it, and uses the noun for a poem that its Poem Mode strings use (section 4).

### `everych.proseCount`

- **en** (source): Other chapters that would change: {n} of {total}. Poems are left as they are.
- **es** Español: `Otros capítulos que cambiarían: {n} de {total}. Los poemas se dejan como están.`
- **fr** Français: `Autres chapitres qui changeraient : {n} sur {total}. Les poèmes restent tels quels.`
- **de** Deutsch: `Andere Kapitel, die sich ändern würden: {n} von {total}. Gedichte bleiben, wie sie sind.`
- **it** Italiano: `Altri capitoli che cambierebbero: {n} su {total}. Le poesie restano come sono.`
- **pt** Português: `Outros capítulos que mudariam: {n} de {total}. Os poemas ficam como estão.`
- **nl** Nederlands: `Andere hoofdstukken die zouden veranderen: {n} van {total}. Gedichten blijven zoals ze zijn.`
- **pl** Polski: `Inne rozdziały, które by się zmieniły: {n} z {total}. Wiersze zostają bez zmian.`
- **ru** Русский: `Другие главы, которые изменятся: {n} из {total}. Стихотворения остаются как есть.`
- **tr** Türkçe: `Değişecek diğer bölümler: {n} / {total}. Şiirler olduğu gibi kalır.`
- **ar** العربية: `الفصول الأخرى التي ستتغيّر: {n} من {total}. القصائد تبقى كما هي.`
- **ja** 日本語: `変更されるほかの章：{total} 章中 {n} 章。詩はそのままです。`
- **zh-Hans** 简体中文: `将更改的其他章节：{total} 章中的 {n} 章。诗歌保持不变。`
- **hi** हिन्दी: `बाकी अध्याय जो बदलेंगे: {total} में से {n}। कविताओं को जैसा है वैसा छोड़ा गया है।`
- **mr** मराठी: `बदलतील अशी इतर प्रकरणे: {total} पैकी {n}. कविता आहेत तशाच ठेवल्या जातात.`

### `everych.proseSame`

- **en** (source): Every other chapter that is not a poem already has this.
- **es** Español: `Todos los demás capítulos que no son poemas ya lo tienen así.`
- **fr** Français: `Tous les autres chapitres qui ne sont pas des poèmes ont déjà ce réglage.`
- **de** Deutsch: `Alle anderen Kapitel, die keine Gedichte sind, haben das bereits.`
- **it** Italiano: `Tutti gli altri capitoli che non sono poesie sono già così.`
- **pt** Português: `Todos os outros capítulos que não são poemas já estão assim.`
- **nl** Nederlands: `Elk ander hoofdstuk dat geen gedicht is, heeft dit al.`
- **pl** Polski: `Wszystkie pozostałe rozdziały, które nie są wierszami, już to mają.`
- **ru** Русский: `Во всех остальных главах, кроме стихотворений, уже так.`
- **tr** Türkçe: `Şiir olmayan diğer bütün bölümlerde zaten böyle.`
- **ar** العربية: `كل الفصول الأخرى التي ليست قصائد على هذا الإعداد بالفعل.`
- **ja** 日本語: `詩ではないほかの章はすべて、すでにこの設定です。`
- **zh-Hans** 简体中文: `其他不是诗歌的章节都已是这个设置。`
- **hi** हिन्दी: `बाकी हर अध्याय में, जो कविता नहीं है, यह पहले से है।`
- **mr** मराठी: `कविता नसलेल्या इतर प्रत्येक प्रकरणात हे आधीच आहे.`

### `everych.proseNone`

- **en** (source): Every other chapter is a poem, and poems are left as they are.
- **es** Español: `Todos los demás capítulos son poemas, y los poemas se dejan como están.`
- **fr** Français: `Tous les autres chapitres sont des poèmes, et les poèmes restent tels quels.`
- **de** Deutsch: `Alle anderen Kapitel sind Gedichte, und Gedichte bleiben, wie sie sind.`
- **it** Italiano: `Tutti gli altri capitoli sono poesie, e le poesie restano come sono.`
- **pt** Português: `Todos os outros capítulos são poemas, e os poemas ficam como estão.`
- **nl** Nederlands: `Elk ander hoofdstuk is een gedicht, en gedichten blijven zoals ze zijn.`
- **pl** Polski: `Wszystkie pozostałe rozdziały są wierszami, a wiersze zostają bez zmian.`
- **ru** Русский: `Все остальные главы — стихотворения, а стихотворения остаются как есть.`
- **tr** Türkçe: `Diğer bütün bölümler şiir; şiirler olduğu gibi kalır.`
- **ar** العربية: `كل الفصول الأخرى قصائد، والقصائد تبقى كما هي.`
- **ja** 日本語: `ほかの章はすべて詩です。詩はそのままです。`
- **zh-Hans** 简体中文: `其他章节都是诗歌，诗歌保持不变。`
- **hi** हिन्दी: `बाकी हर अध्याय एक कविता है, और कविताओं को जैसा है वैसा छोड़ा जाता है।`
- **mr** मराठी: `इतर प्रत्येक प्रकरण कविता आहे, आणि कविता आहेत तशाच ठेवल्या जातात.`

## 6. The keystroke rescue: letters that could not be put back (2 keys, 2026-11-27)

When a change made in another tab takes away letters this writer had just typed, the studio's keystroke rescue puts
them back between their words (`studio/src/editor/rescueEditor.ts`). Letters it could not put back (the other tab had
them and deleted them, or their words were gone) are told once, quietly, with the exact count, as an Info toast
(`studio/src/editor/rescueNotice.ts`, `ChapterEditor.tsx`; V's ruling). A report with nothing lost says nothing.
Its 2 keys are in `client/index.html` `UI_STRINGS` (the `BEUK:keystrokerescue` block, `RESCUE_STRINGS`): `rescue.lost`
and its `Plural` twin `rescue.lostPlural`. English is the source; the English wording itself is V's to confirm in the
PR (the design's draft said "made at the same moment", which is not true of letters the other tab had seen and
deleted). The 12 other languages below are drafts written by Claude: not approved, not read by a native speaker.
The Hindi and Marathi drafts of both keys are in section 7, under "Keys added on main since 340cb22".

How the drafts were made:

- `{n}` is kept byte for byte, once in each string; `studio/test/keystroke-rescue-ui.test.tsx` checks it in every
  language, and that no string is empty, still the English, or has an exclamation mark.
- Plurals: 1.0's rule, the `Plural` twin when n is not 1 (as `offline.pending` / `offline.pendingPlural` and
  `next.textWarning`). **pl**, **ru** and **ar** word the twin with the count after a colon, which fits every count, as
  their `next.textWarningPlural` does. **tr**, **ja** and **zh-Hans** do not pluralise after a number, so their two
  strings are the same.
- Words follow the neighbouring 1.0 strings: the tab as `next.bookReplaced` and `local.detailFailed` name it (pestaña,
  onglet, Tab, scheda, separador, tabblad, karta, вкладка, sekme, علامة تبويب, タブ, 标签页). The address form follows
  each language's 1.0 strings (`bible.seriesKept`, `local.detailFailed`): *tú* in Spanish and Italian, *vous* in
  French, *Sie* in German, the third-person verb in Portuguese ("escreveu"), *u* in Dutch, *siz* in Turkish, *вы* in
  Russian; Polish without a person ("wpisana", as "Wpisana nazwa"); Arabic in the second person ("كتبته", as
  `bible.seriesKept`); Japanese without a pronoun; Chinese *你*.

Points worth a look when you read them:

- **letter**: every draft says letter as the English does (letra, lettre, Buchstabe, lettera, letra, letter, litera,
  буква, harf, حرف, 文字), except **zh-Hans**, which says 字符 (character): 字 alone reads as a Chinese character, and
  `next.textWarning` already uses 字符 there.
- **went with a change**: no language here has a natural word for word "went with". The drafts say "was lost with" (es
  "se perdió con", de "verloren gegangen", it "andata persa", pt "perdeu-se", nl "verloren gegaan bij", tr "kayboldu"),
  "left with" (fr "est partie avec") or "disappeared together with" (pl "zniknęła wraz ze", ru "пропала вместе с",
  ar "ضاع مع", ja "とともに消え", zh-Hans "随…一起消失了").
- **put back**: es "reponer", fr "remise en place", de "wieder eingefügt", it "rimetterla al suo posto", pt "repô-la",
  nl "teruggezet", pl "przywrócić", ru "вернуть", tr "geri getirilemedi", ar "إعادته", ja "元に戻せませんでした",
  zh-Hans "放回原处".
- **fr** says "tapée" for typed, as `ir.k.txtLinesUnsure` ("tapé"); `bible.seriesKept` says "saisi" for a name typed
  into a field.
- **ar** keeps the figure before the noun in the singular ("{n} حرف"), as `next.textWarning` does.
- **ja** "元に戻せませんでした" uses the app's Undo verb (元に戻す), so it may read as "Undo failed". Consider
  "戻せませんでした" or "復元できませんでした". The draft is unchanged: the native reader decides.
- **ru** `rescue.lostPlural` copies the awkward shape of `next.textWarningPlural` ("Набранных вами букв, которые …:
  {n}."). A cleaner draft: "Не удалось вернуть набранные вами буквы, пропавшие вместе с изменением в другой
  вкладке: {n}." The draft is unchanged: the native reader decides.
- If the English changes in the PR, all 24 drafts change with it.

When it is said: once per remote change that cost the writer letters, with the count of letters the other tab
had and deleted (vetoed) plus the letters whose words were gone (unplaced). It is **not** said for a paragraph made
only of this writer's "own" letters, whether the other tab deleted it outright or rebuilt it (ruling R6b,
2026-11-27, premise corrected by R6c; `studio/src/editor/rescueCore.ts`). "Own" means letters carrying this
session's document id. A book reopened from the device keeps its letters' original ids, so there "own" means
letters typed this session; but a book imported this session is written whole under this session's id, so its
imported letters are "own" too, and the rescue cannot tell them from typed ones. It therefore says nothing for an
all-own paragraph (it counts them `uncounted`): this also silences letters really typed this session. Whether to
tell there (and how to avoid a false claim in an import session) is open for V in the PR.

### `rescue.lost`

- **en** (source): {n} letter you typed went with a change made in another tab, and could not be put back.
- **es** Español: `{n} letra que escribiste se perdió con un cambio hecho en otra pestaña y no se pudo reponer.`
- **fr** Français: `{n} lettre que vous avez tapée est partie avec une modification faite dans un autre onglet et n’a pas pu être remise en place.`
- **de** Deutsch: `{n} Buchstabe, den Sie getippt haben, ist mit einer Änderung in einem anderen Tab verloren gegangen und konnte nicht wieder eingefügt werden.`
- **it** Italiano: `{n} lettera che hai scritto è andata persa con una modifica fatta in un’altra scheda e non è stato possibile rimetterla al suo posto.`
- **pt** Português: `{n} letra que escreveu perdeu-se com uma alteração feita noutro separador e não foi possível repô-la.`
- **nl** Nederlands: `{n} letter die u typte is verloren gegaan bij een wijziging in een ander tabblad en kon niet worden teruggezet.`
- **pl** Polski: `{n} wpisana litera zniknęła wraz ze zmianą wprowadzoną w innej karcie i nie dało się jej przywrócić.`
- **ru** Русский: `{n} набранная вами буква пропала вместе с изменением в другой вкладке, и её не удалось вернуть.`
- **tr** Türkçe: `Yazdığınız {n} harf, başka bir sekmede yapılan bir değişiklikle kayboldu ve geri getirilemedi.`
- **ar** العربية: `{n} حرف كتبته ضاع مع تغيير أُجري في علامة تبويب أخرى، وتعذّرت إعادته.`
- **ja** 日本語: `入力した {n} 文字が別のタブでの変更とともに消え、元に戻せませんでした。`
- **zh-Hans** 简体中文: `你输入的 {n} 个字符随另一个标签页中的更改一起消失了，无法放回原处。`

### `rescue.lostPlural`

- **en** (source): {n} letters you typed went with a change made in another tab, and could not be put back.
- **es** Español: `{n} letras que escribiste se perdieron con un cambio hecho en otra pestaña y no se pudieron reponer.`
- **fr** Français: `{n} lettres que vous avez tapées sont parties avec une modification faite dans un autre onglet et n’ont pas pu être remises en place.`
- **de** Deutsch: `{n} Buchstaben, die Sie getippt haben, sind mit einer Änderung in einem anderen Tab verloren gegangen und konnten nicht wieder eingefügt werden.`
- **it** Italiano: `{n} lettere che hai scritto sono andate perse con una modifica fatta in un’altra scheda e non è stato possibile rimetterle al loro posto.`
- **pt** Português: `{n} letras que escreveu perderam-se com uma alteração feita noutro separador e não foi possível repô-las.`
- **nl** Nederlands: `{n} letters die u typte zijn verloren gegaan bij een wijziging in een ander tabblad en konden niet worden teruggezet.`
- **pl** Polski: `Nie dało się przywrócić wpisanych liter, które zniknęły wraz ze zmianą wprowadzoną w innej karcie: {n}.`
- **ru** Русский: `Набранных вами букв, которые пропали вместе с изменением в другой вкладке и которые не удалось вернуть: {n}.`
- **tr** Türkçe: `Yazdığınız {n} harf, başka bir sekmede yapılan bir değişiklikle kayboldu ve geri getirilemedi.`
- **ar** العربية: `عدد الأحرف التي كتبتها وضاعت مع تغيير أُجري في علامة تبويب أخرى وتعذّرت إعادتها: {n}.`
- **ja** 日本語: `入力した {n} 文字が別のタブでの変更とともに消え、元に戻せませんでした。`
- **zh-Hans** 简体中文: `你输入的 {n} 个字符随另一个标签页中的更改一起消失了，无法放回原处。`

## 7. Hindi and Marathi — two whole interface packs (3,012 keys each, 2026-11-26; 3,026 after merging main, 2026-11-27)

**Every string in both packs is an unreviewed draft written by Claude.** V asked for them so his parents can use the studio
and give feedback; V (and they) are the native-speaker review. Nothing here is approved until V says so.

Where they live: `client/index.html`, the `BEUK:ui-hi-mr` block (after `/BEUK:next-strings`), one `UI_STRINGS["hi"]` and one
`UI_STRINGS["mr"]` object carrying every key of `UI_STRINGS.en`. The easiest review is in the studio itself: the language
menu (globe, top right) → हिन्दी or मराठी.

How they were made:

- Register (V, 2026-11-26): Hindi is everyday Hindustani with common English loanwords (किताब, सेव करें, एक्सपोर्ट), polite आप.
  Marathi is everyday Pune/Mumbai Marathi, तुम्ही, no nukta. Western digits throughout.
- One shared glossary for every chunk: `docs/ui-hi-mr-glossary.md`. Change a term there first, then in the pack.
- A checker proved, for every key: present, the same `{placeholders}`, the same HTML tags, Devanagari present where the
  English has words, no added exclamation marks, no nukta in Marathi.
- Sentences that name another Beuk screen use that screen's translated label in quotes. The account page stays English,
  so "Download all my data" is quoted in English.

Words most worth a look (each appears many times, so changing one means a find-and-replace across the pack):

| English | Hindi draft | Marathi draft | Why it's worth a look |
|---|---|---|---|
| Covenant | अनुबंध | करार | both lean "contract"; the feature is the book's people/places/things |
| book | किताब | पुस्तक | |
| section | सेक्शन | विभाग | |
| chapter | अध्याय | प्रकरण | |
| shelf | शेल्फ़ (masculine) | शेल्फ | Hindi gender was mixed in the drafts; normalised to आपका शेल्फ़ |
| Paper / Candlelight themes | कागज़ / मोमबत्ती की रोशनी | कागद / मेणबत्ती | |
| export / preview | एक्सपोर्ट / प्रीव्यू | एक्सपोर्ट / प्रीव्ह्यू | loanwords on purpose |
| Lore (Covenant entry type) | दंतकथा | दंतकथा | means "legend"; alternative कहानी की दुनिया / कथेचे जग |
| Pass / Fail | पास / फ़ेल | पास / फेल | |
| Stop (read aloud) | रोकें | थांबवा | kept apart from Close (बंद करें / बंद करा) |

Strings to check on screen, not just in the list:

- `ir.card.sections`, `ir.card.pages` (and their `Plural` twins): sentence fragments joined at runtime.
- `creator.sample*`: Theme Creator sample text is translated (as ja, ar and ru are), so it shows in Devanagari, not in the
  Latin face being previewed.
- The interface font: Karla/Inter have no Devanagari, so the menus fall back to the device's own Devanagari sans
  (`Nirmala UI` on Windows, `Kohinoor Devanagari` on Apple, `Noto Sans Devanagari` on Android). No font file was added.

Also drafts in this set:

- `STARTER_TEXT.hi` and `STARTER_TEXT.mr` (the 13 back-matter starter texts: About the Author, Acknowledgements, Also by, the
  review and newsletter asks, the colophon). Hindi `about.first` says लिखता/लिखती हूँ because the writer's gender is unknown.
- Marathi is now a book language too (`LANG_PACKS.mr`, dictation `mr-IN`): the studio's rule is that every interface
  language is also a book language. Devanagari text is told apart from Hindi by its commonest words (आहे, आणि, नाही …
  against है, और, नहीं …); a writer can always pick the language by hand. Since the 2026-11-27 review the Marathi list
  holds only words Hindi does not use (होता / होती / होते / आता / केले / पण / तुम्ही were taken out), Marathi needs a clear
  margin (at least 3 of its words and twice the Hindi count), and anything less stays Hindi, as it was before Marathi.

### Keys added on main since 340cb22 (14 keys, 2026-11-27)

Merging main into this branch brought 14 English keys that the hi/mr packs did not have yet. The l10n guard
(`tests/localization.test.ts`) requires every interface language to carry every English key, so each got a Hindi and a
Marathi draft, written into the `BEUK:ui-hi-mr` block in English key order. **All 28 are UNSIGNED drafts; none is approved.** They were drafted by
Claude by hand, with `docs/ui-hi-mr-glossary.md` and the neighbouring hi/mr strings (no translation service or API was
called), in the same register as the rest of the packs: Hindi with आप, Marathi with तुम्ही, no nukta in Marathi, Western
digits, `{placeholders}` byte for byte.

Every other pack still carries English placeholders for `preview.deviceLabel`, `preview.desk.toggle` and the ten cover
picture keys (main's `BEUK:coverpan strings` says so until V signs off); hi and mr have drafts for them because these two
packs are whole drafts anyway. If V prefers the English placeholders there too, they can be swapped back.

Points worth a look:

- **rescue.lost / rescue.lostPlural**: "went with a change" is said as "went along with a change" (hi चला गया / चले गए,
  mr गेले / गेली); "put back" as hi वापस नहीं लाया जा सका (as restore → वापस लाएँ) and mr पुन्हा जागेवर आणता आले नाही.
  Letter is अक्षर in both, as `next.textWarning` says it.
- **front cover**: hi सामने वाला कवर and mr पुढचे मुखपृष्ठ, as `covermk.spine.bgFront` ("Follow the front") already says.
- **Picture — across / down**: the slider names are said by direction (hi दाएँ-बाएँ / ऊपर-नीचे, mr डावीकडे-उजवीकडे / वर-खाली).
- **store.c.cdpi.fixZoom** names the slider in quotes by its translated label (“तस्वीर — ज़ूम”, “चित्र — झूम”), per the
  glossary's rule for naming another control; the English has the label in parentheses without quotes.
- **soft** (a picture that may look soft): hi धुंधली, mr धूसर, as `store.c.textK.tintsFix` says it.

#### `preview.deviceLabel`

- where: the preview device menu's accessible name (`data-i18n-aria` on `#deviceBar`)
- **en** (source): Preview device
- **hi** हिन्दी: `प्रीव्यू डिवाइस`
- **mr** मराठी: `प्रीव्ह्यू डिव्हाइस`

#### `preview.desk.toggle`

- where: the reading desk's fold button (`BEUK:deskfold`)
- **en** (source): Chapters and page counts
- **hi** हिन्दी: `अध्याय और पेजों की गिनती`
- **mr** मराठी: `प्रकरणे आणि पानसंख्या`

#### `rescue.lost`

- where: the keystroke rescue (`BEUK:keystrokerescue`, section 6)
- **en** (source): {n} letter you typed went with a change made in another tab, and could not be put back.
- **hi** हिन्दी: `आपने जो {n} अक्षर टाइप किया था, वह दूसरे टैब में किए गए एक बदलाव के साथ चला गया, और उसे वापस नहीं लाया जा सका।`
- **mr** मराठी: `तुम्ही टाइप केलेले {n} अक्षर दुसऱ्या टॅबमध्ये केलेल्या एका बदलासोबत गेले, आणि ते पुन्हा जागेवर आणता आले नाही.`

#### `rescue.lostPlural`

- where: the keystroke rescue, the `Plural` twin
- **en** (source): {n} letters you typed went with a change made in another tab, and could not be put back.
- **hi** हिन्दी: `आपने जो {n} अक्षर टाइप किए थे, वे दूसरे टैब में किए गए एक बदलाव के साथ चले गए, और उन्हें वापस नहीं लाया जा सका।`
- **mr** मराठी: `तुम्ही टाइप केलेली {n} अक्षरे दुसऱ्या टॅबमध्ये केलेल्या एका बदलासोबत गेली, आणि ती पुन्हा जागेवर आणता आली नाहीत.`

#### `covermk.picHint`

- where: cover picture move and zoom (`BEUK:coverpan strings`)
- **en** (source): Drag the picture on the cover, away from the text, to choose what shows. It always fills the cover.
- **hi** हिन्दी: `क्या दिखे, यह चुनने के लिए कवर पर तस्वीर को टेक्स्ट से हटकर किसी जगह से खींचें। तस्वीर हमेशा पूरा कवर भरती है।`
- **mr** मराठी: `काय दिसावे ते निवडण्यासाठी मुखपृष्ठावरचे चित्र मजकुरापासून दूर कुठूनही धरून ओढा. चित्र नेहमी संपूर्ण मुखपृष्ठ भरते.`

#### `covermk.picH`

- where: cover picture move and zoom (`BEUK:coverpan strings`)
- **en** (source): Picture — across
- **hi** हिन्दी: `तस्वीर — दाएँ-बाएँ`
- **mr** मराठी: `चित्र — डावीकडे-उजवीकडे`

#### `covermk.picV`

- where: cover picture move and zoom (`BEUK:coverpan strings`)
- **en** (source): Picture — down
- **hi** हिन्दी: `तस्वीर — ऊपर-नीचे`
- **mr** मराठी: `चित्र — वर-खाली`

#### `covermk.picZoom`

- where: cover picture move and zoom (`BEUK:coverpan strings`)
- **en** (source): Picture — zoom
- **hi** हिन्दी: `तस्वीर — ज़ूम`
- **mr** मराठी: `चित्र — झूम`

#### `covermk.resetPic`

- where: cover picture move and zoom (`BEUK:coverpan strings`)
- **en** (source): Reset picture
- **hi** हिन्दी: `तस्वीर पहले जैसी करें`
- **mr** मराठी: `चित्र पूर्वीसारखे करा`

#### `covermk.picSoft`

- where: cover picture move and zoom (`BEUK:coverpan strings`)
- **en** (source): At this zoom the picture prints at about {ppi} pixels per inch on the print cover — under {need}, so it may look soft. Zoom out, or use a larger picture.
- **hi** हिन्दी: `इस ज़ूम पर तस्वीर प्रिंट कवर पर लगभग {ppi} पिक्सेल प्रति इंच पर छपती है — {need} से कम, इसलिए यह धुंधली दिख सकती है। ज़ूम कम करें, या बड़ी तस्वीर लगाएँ।`
- **mr** मराठी: `या झूमवर चित्र प्रिंट मुखपृष्ठावर सुमारे {ppi} पिक्सेल प्रति इंच इतके छापले जाते — {need} पेक्षा कमी, त्यामुळे ते धूसर दिसू शकते. झूम कमी करा, किंवा मोठे चित्र वापरा.`

#### `store.c.cdpi.failZoom`

- where: cover picture move and zoom (`BEUK:coverpan strings`)
- **en** (source): The cover artwork “{image}” is zoomed to {zoom} on the front cover, which leaves it {dpi} DPI there; {store} asks for {need}.
- **hi** हिन्दी: `कवर आर्टवर्क “{image}” सामने वाले कवर पर {zoom} तक ज़ूम किया गया है, जिससे वहाँ वह {dpi} DPI रह जाता है; {store} {need} माँगता है।`
- **mr** मराठी: `मुखपृष्ठ चित्र “{image}” पुढच्या मुखपृष्ठावर {zoom} पर्यंत झूम केले आहे, त्यामुळे तिथे ते {dpi} DPI राहते; {store} {need} मागते.`

#### `store.c.cdpi.fixZoom`

- where: cover picture move and zoom (`BEUK:coverpan strings`)
- **en** (source): Zoom the picture out in the cover maker (Picture — zoom), or supply a larger picture.
- **hi** हिन्दी: `कवर मेकर में तस्वीर का ज़ूम कम करें (“तस्वीर — ज़ूम”), या बड़ी तस्वीर दें।`
- **mr** मराठी: `मुखपृष्ठ मेकरमध्ये चित्राचा झूम कमी करा (“चित्र — झूम”), किंवा मोठे चित्र द्या.`

#### `covermk.picSoftLarger`

- where: cover picture move and zoom (`BEUK:coverpan strings`)
- **en** (source): At this zoom the picture prints at about {ppi} pixels per inch on the print cover — under {need}, so it may look soft. Even at 100% it is about {full}, so zooming out will not sharpen it: use a larger picture.
- **hi** हिन्दी: `इस ज़ूम पर तस्वीर प्रिंट कवर पर लगभग {ppi} पिक्सेल प्रति इंच पर छपती है — {need} से कम, इसलिए यह धुंधली दिख सकती है। 100% पर भी यह लगभग {full} है, इसलिए ज़ूम कम करने से यह साफ़ नहीं होगी: बड़ी तस्वीर लगाएँ।`
- **mr** मराठी: `या झूमवर चित्र प्रिंट मुखपृष्ठावर सुमारे {ppi} पिक्सेल प्रति इंच इतके छापले जाते — {need} पेक्षा कमी, त्यामुळे ते धूसर दिसू शकते. 100% वरसुद्धा ते सुमारे {full} आहे, त्यामुळे झूम कमी केल्याने ते स्पष्ट होणार नाही: मोठे चित्र वापरा.`

#### `store.c.cdpi.okZoom`

- where: cover picture move and zoom (`BEUK:coverpan strings`)
- **en** (source): The cover artwork “{image}” ({px} px) is zoomed to {zoom} on the front cover, which leaves it {dpi} DPI there, its lowest anywhere on the wrap ({need} needed).
- **hi** हिन्दी: `कवर आर्टवर्क “{image}” ({px} px) सामने वाले कवर पर {zoom} तक ज़ूम किया गया है, जिससे वहाँ वह {dpi} DPI देता है — पूरे रैप पर उसका सबसे कम ({need} चाहिए)।`
- **mr** मराठी: `मुखपृष्ठ चित्र “{image}” ({px} px) पुढच्या मुखपृष्ठावर {zoom} पर्यंत झूम केले आहे, त्यामुळे तिथे ते {dpi} DPI देते — संपूर्ण रॅपवरचे त्याचे सर्वात कमी ({need} लागते).`

### Updated drafts: quoted button names that did not match the button (3 strings, 2026-11-27)

A review found three drafts that quote a button by a name the button does not carry. Each now quotes the button's own
label in the same language, character for character. **They are still UNSIGNED drafts**, like the rest of this section;
only the quoted names changed.

#### `store.nc.notRun` (hi)

- quotes `store.runServer`, whose hi label is `सर्वर पर पूरी जाँच चलाएँ`
- was: `इसकी जाँच Beuk सर्वर करता है: “सर्वर की पूरी जाँच चलाएँ” दबाएँ।`
- now: `इसकी जाँच Beuk सर्वर करता है: “सर्वर पर पूरी जाँच चलाएँ” दबाएँ।`

#### `store.nc.notRun` (mr)

- quotes `store.runServer`, whose mr label is `संपूर्ण सर्व्हर तपासणी चालवा`
- was: `हे Beuk सर्व्हर तपासतो: “सर्व्हरची पूर्ण तपासणी चालवा” दाबा.`
- now: `हे Beuk सर्व्हर तपासतो: “संपूर्ण सर्व्हर तपासणी चालवा” दाबा.`

#### `bible.seriesConflictNote` (mr)

- quotes `offline.keepMine` (mr `माझी प्रत ठेवा`), `offline.useShelf` (mr `शेल्फवरची प्रत वापरा`) and `offline.keepBoth`
  (mr `दोन्ही ठेवा`, already right)
- was: `“माझी ठेवा” शेल्फवरील प्रतीच्या जागी या डिव्हाइसवरील प्रत ठेवते. “शेल्फवरील प्रत वापरा” या डिव्हाइसवरील प्रतीच्या जागी शेल्फवरील प्रत ठेवते. मालिकेचा करार एकच असतो, त्यामुळे इथे “दोन्ही ठेवा” नाही.`
- now: `“माझी प्रत ठेवा” शेल्फवरील प्रतीच्या जागी या डिव्हाइसवरील प्रत ठेवते. “शेल्फवरची प्रत वापरा” या डिव्हाइसवरील प्रतीच्या जागी शेल्फवरील प्रत ठेवते. मालिकेचा करार एकच असतो, त्यामुळे इथे “दोन्ही ठेवा” नाही.`
- the hi note already quoted all three hi labels exactly; it is unchanged.

## 8. The ARC panel in the 2.0 studio (73 keys, 2026-11-27; the final fix wave added 15, changed 3 and removed 1)

The author's side of ARC campaigns, slice 1 (`studio/src/arc/ArcPanel.tsx`): a section in the export screen's archive
group ("Run an ARC" / "Open your ARC") and the dialog that starts one campaign for the desk book and runs it (the signup
link, the counts, the reader list with Approve / Decline / Close this copy, Close sign-ups, Delete this ARC). Its keys are in
`client/index.html` `UI_STRINGS`: the `BEUK:arc` block (`ARC_STRINGS`, English and the 12 packs beside it) and, for Hindi
and Marathi, the `BEUK:ui-hi-mr` block, in English key order after `tool.verseInPoem`.

**English.** Three strings are fixed, word for word, by the plan and the spec: `arcp.stamp` (the Global Constraint's author
panel line, V's), `arcp.noReview` and `arcp.deleteConfirm` (the plan's, kept by ruling F15). Every other English string is
Claude's and is V's to confirm in the PR. **All 14 other languages below are drafts written by Claude by hand: not approved,
not read by a native speaker.** No translation service or API was called.

How the drafts were made:

- `{placeholders}` byte for byte (a generator refused any draft whose set differed from English), none empty, none still
  the English, no added exclamation mark, no nukta in Marathi.
- Amazon rule (plan Global Constraints): no draft says "in exchange for a review" or treats a review as owed; `arcp.noReview`
  says readers are never asked and reviewing is their choice, in each language.
- Address form as each pack's neighbouring strings: *tú* (es, it), *vous* (fr), *Sie* (de), the third person (pt), *u*
  (nl), Polish without a person where it can (imperatives as the pack's buttons), *вы* (ru), *siz* (tr), the second person
  (ar), no pronoun (ja), *你* (zh-Hans), *आप* (hi), *तुम्ही* (mr).
- "ARC" stays as the acronym in every language (the section heading explains it once: advance copies, then "(ARC)"); "EPUB",
  "Beuk", "Goodreads" and "Amazon" stay as they are.
- Counts stand after a colon (`arcp.claimedN`, `arcp.pendingN`), so no string needs a plural form. **pl**, **ru** and **tr**
  put the date in `arcp.endedSum` after a colon too, so it reads with any date format.
- Book copy and the Copy button are different words everywhere (es ejemplar / Copiar, de Exemplar / Kopieren, hi प्रति / कॉपी करें …).

**Final fix wave (2026-11-27; rulings C8 and P8, final review Important 2 and 3, minor 6).** New keys:
`arcp.copyNo` (the reader number the author now sees), `arcp.linkNone` (the signup link is shown at all times now, so
this replaces `arcp.linkHidden`, which is gone: it said the link is shown only when made), `arcp.declineConfirm` and
`arcp.newLinkConfirm` (confirms that default to No), `arcp.holdersN` (the holders line when the server sends no version
label: no invented "v1.0"), the four `arcp.mailWhy.*` (the four reasons ARC mail is off) and the four `arcp.sendWhy.*`
(the four reasons a reader email did not go), `arcp.pastH` (earlier campaigns, listed with their readers) and
`arcp.datesBad` (the start form's date range). Changed: `arcp.revokeConfirm` (it now names the reader, `{name}` and
`{email}`), `arcp.endedSum` ("This ARC ended…": several ended campaigns can be listed, so "your last" no longer fits) and
`arcp.endedWaiting` (says that an ended campaign's waiting readers can only be declined). All Claude's English and
Claude's drafts, unsigned like the rest. In **pl** and **ru** the confirms put `{name}` after a colon (*Odrzucić
zgłoszenie: {name}*, *Закрыть экземпляр: {name}*) so the name stays in the nominative; **hi** `arcp.declineConfirm` uses
the passive (*प्रति नहीं भेजी जाएगी*) so no verb carries the writer's gender.

Points worth a look:

- **`arcp.mailOff`** fills `{reason}` with one of the four `arcp.mailWhy.*` lines (final fix wave), which keep the
  server setting's name as it is (`ARC_MAIL_FROM`, `ARC_SMTP_URL`, `ARC_SUPPRESSION_SALT`); a reason the panel does not
  know is shown as the server sends it, in English.
- **`arcp.notSent`** fills `{detail}` with one of the four `arcp.sendWhy.*` lines (final fix wave); the agreement of
  `arcp.sendWhy.refused` follows each language's word for the email in `arcp.notSent` (es *lo*, de *sie*, it *l'…accettata*).
- **`arcp.stamp`** is the panel's line. The stamp inside readers' EPUBs stays English (ruling F16); these drafts do not change it.
- **ja** `arcp.closeConfirm` says 取り消せません (cannot be cancelled), not 元に戻せません, so it does not read as the app's Undo.
- **ja** `arcp.stamp` says 海賊版の作り手 (a maker of pirated copies) for "pirate"; **zh-Hans** 盗版者; **tr** korsan; **ar** قرصان.
- **de** uses *das ARC* (das Exemplar); **nl** *de ARC*; **mr** neuter *ARC* (तुमचे ARC).
- **hi** `arcp.approval` is "हर पाठक मेरी मंज़ूरी से जुड़े" so it carries no grammatical gender for the writer.

### `arcp.secH`

- **en** (source, Claude's): Advance review copies
- **es** Español: `Ejemplares anticipados (ARC)`
- **fr** Français: `Exemplaires en avant-première (ARC)`
- **de** Deutsch: `Vorab-Exemplare (ARC)`
- **it** Italiano: `Copie in anteprima (ARC)`
- **pt** Português: `Exemplares antecipados (ARC)`
- **nl** Nederlands: `Voorpublicatie-exemplaren (ARC)`
- **pl** Polski: `Egzemplarze przedpremierowe (ARC)`
- **ru** Русский: `Сигнальные экземпляры (ARC)`
- **tr** Türkçe: `Ön okuma kopyaları (ARC)`
- **ar** العربية: `نسخ مسبقة للقرّاء (ARC)`
- **hi** हिन्दी: `रिलीज़ से पहले की प्रतियाँ (ARC)`
- **mr** मराठी: `प्रकाशनापूर्वीच्या प्रती (ARC)`
- **ja** 日本語: `発売前の献本（ARC）`
- **zh-Hans** 简体中文: `预发本（ARC）`

### `arcp.secSub`

- **en** (source, Claude's): Give early readers a free copy before launch. They sign up through an unlisted link, and each copy names its reader.
- **es** Español: `Regala un ejemplar a tus primeros lectores antes del lanzamiento. Se apuntan con un enlace no listado, y cada ejemplar lleva el nombre de su lector.`
- **fr** Français: `Offrez un exemplaire gratuit à vos premiers lecteurs avant la sortie. Ils s'inscrivent par un lien non répertorié, et chaque exemplaire porte le nom de son lecteur.`
- **de** Deutsch: `Geben Sie ersten Lesern vor dem Erscheinen ein kostenloses Exemplar. Die Anmeldung läuft über einen nicht gelisteten Link, und jedes Exemplar nennt seinen Leser.`
- **it** Italiano: `Regala una copia ai tuoi primi lettori prima dell'uscita. Si iscrivono tramite un link non elencato, e ogni copia porta il nome del suo lettore.`
- **pt** Português: `Ofereça um exemplar aos primeiros leitores antes do lançamento. Inscrevem-se através de um link não listado, e cada exemplar tem o nome do seu leitor.`
- **nl** Nederlands: `Geef eerste lezers vóór de verschijning een gratis exemplaar. Ze melden zich aan via een niet-openbare link, en elk exemplaar draagt de naam van de lezer.`
- **pl** Polski: `Pierwsi czytelnicy dostają darmowy egzemplarz przed premierą. Zapisują się przez niepubliczny link, a w każdym egzemplarzu jest imię jego czytelnika.`
- **ru** Русский: `Подарите первым читателям бесплатный экземпляр до выхода книги. Они записываются по неопубликованной ссылке, и в каждом экземпляре указано имя его читателя.`
- **tr** Türkçe: `İlk okurlarınıza çıkıştan önce ücretsiz bir kopya verin. Listelenmeyen bir bağlantıyla kaydolurlar ve her kopyada okurunun adı yazar.`
- **ar** العربية: `امنح قرّاءك الأوائل نسخة مجانية قبل الإصدار. يسجّلون عبر رابط غير مُدرج، وتحمل كل نسخة اسم قارئها.`
- **hi** हिन्दी: `रिलीज़ से पहले अपने पहले पाठकों को एक मुफ़्त प्रति दें। वे एक बिना-सूचीबद्ध लिंक से साइन अप करते हैं, और हर प्रति पर उसके पाठक का नाम होता है।`
- **mr** मराठी: `प्रकाशनापूर्वी तुमच्या पहिल्या वाचकांना एक मोफत प्रत द्या. ते एका यादीत नसलेल्या लिंकवरून नोंदणी करतात, आणि प्रत्येक प्रतीवर तिच्या वाचकाचे नाव असते.`
- **ja** 日本語: `発売前に、最初の読者へ無料の献本を届けます。読者は非公開のリンクから申し込み、献本にはそれぞれ読者の名前が入ります。`
- **zh-Hans** 简体中文: `在发售前，把免费的书送给第一批读者。他们通过不公开的链接报名，每一份都写有读者的名字。`

### `arcp.run`

- **en** (source, Claude's): Run an ARC
- **es** Español: `Iniciar un ARC`
- **fr** Français: `Lancer un ARC`
- **de** Deutsch: `ARC starten`
- **it** Italiano: `Avvia un ARC`
- **pt** Português: `Iniciar um ARC`
- **nl** Nederlands: `Een ARC starten`
- **pl** Polski: `Rozpocznij ARC`
- **ru** Русский: `Запустить ARC`
- **tr** Türkçe: `ARC başlat`
- **ar** العربية: `ابدأ حملة ARC`
- **hi** हिन्दी: `ARC शुरू करें`
- **mr** मराठी: `ARC सुरू करा`
- **ja** 日本語: `ARCを始める`
- **zh-Hans** 简体中文: `开始 ARC`

### `arcp.open`

- **en** (source, Claude's): Open your ARC
- **es** Español: `Abrir tu ARC`
- **fr** Français: `Ouvrir votre ARC`
- **de** Deutsch: `Ihr ARC öffnen`
- **it** Italiano: `Apri il tuo ARC`
- **pt** Português: `Abrir o seu ARC`
- **nl** Nederlands: `Uw ARC openen`
- **pl** Polski: `Otwórz ARC`
- **ru** Русский: `Открыть ваш ARC`
- **tr** Türkçe: `ARC'nizi açın`
- **ar** العربية: `افتح حملة ARC`
- **hi** हिन्दी: `अपना ARC खोलें`
- **mr** मराठी: `तुमचे ARC उघडा`
- **ja** 日本語: `ARCを開く`
- **zh-Hans** 简体中文: `打开你的 ARC`

### `arcp.title`

- **en** (source, Claude's): ARC for “{title}”
- **es** Español: `ARC de «{title}»`
- **fr** Français: `ARC de « {title} »`
- **de** Deutsch: `ARC für „{title}“`
- **it** Italiano: `ARC di «{title}»`
- **pt** Português: `ARC de «{title}»`
- **nl** Nederlands: `ARC voor “{title}”`
- **pl** Polski: `ARC: „{title}”`
- **ru** Русский: `ARC для «{title}»`
- **tr** Türkçe: `“{title}” için ARC`
- **ar** العربية: `حملة ARC لكتاب «{title}»`
- **hi** हिन्दी: `“{title}” का ARC`
- **mr** मराठी: `“{title}” साठी ARC`
- **ja** 日本語: `『{title}』のARC`
- **zh-Hans** 简体中文: `《{title}》的 ARC`

### `arcp.loading`

- **en** (source, Claude's): Reading your ARC…
- **es** Español: `Leyendo tu ARC…`
- **fr** Français: `Lecture de votre ARC…`
- **de** Deutsch: `Ihr ARC wird gelesen…`
- **it** Italiano: `Lettura del tuo ARC…`
- **pt** Português: `A ler o seu ARC…`
- **nl** Nederlands: `Uw ARC wordt gelezen…`
- **pl** Polski: `Wczytywanie ARC…`
- **ru** Русский: `Загружаем ваш ARC…`
- **tr** Türkçe: `ARC'niz okunuyor…`
- **ar** العربية: `جارٍ تحميل حملة ARC…`
- **hi** हिन्दी: `आपका ARC पढ़ा जा रहा है…`
- **mr** मराठी: `तुमचे ARC वाचले जात आहे…`
- **ja** 日本語: `ARCを読み込んでいます…`
- **zh-Hans** 简体中文: `正在读取你的 ARC…`

### `arcp.offline`

- **en** (source, Claude's): Beuk could not be reached. Nothing changed; try again.
- **es** Español: `No se pudo conectar con Beuk. No ha cambiado nada; inténtalo de nuevo.`
- **fr** Français: `Impossible de joindre Beuk. Rien n'a changé ; réessayez.`
- **de** Deutsch: `Beuk ist nicht erreichbar. Nichts wurde geändert; versuchen Sie es erneut.`
- **it** Italiano: `Impossibile raggiungere Beuk. Non è cambiato nulla; riprova.`
- **pt** Português: `Não foi possível contactar o Beuk. Nada mudou; tente novamente.`
- **nl** Nederlands: `Beuk is niet bereikbaar. Er is niets veranderd; probeer het opnieuw.`
- **pl** Polski: `Nie udało się połączyć z Beuk. Nic się nie zmieniło; spróbuj ponownie.`
- **ru** Русский: `Не удалось связаться с Beuk. Ничего не изменилось; попробуйте ещё раз.`
- **tr** Türkçe: `Beuk'e ulaşılamadı. Hiçbir şey değişmedi; yeniden deneyin.`
- **ar** العربية: `تعذّر الوصول إلى Beuk. لم يتغيّر شيء؛ حاول مرة أخرى.`
- **hi** हिन्दी: `Beuk से संपर्क नहीं हो सका। कुछ नहीं बदला; फिर से कोशिश करें।`
- **mr** मराठी: `Beuk शी संपर्क होऊ शकला नाही. काहीही बदलले नाही; पुन्हा प्रयत्न करा.`
- **ja** 日本語: `Beukに接続できませんでした。何も変更されていません。もう一度お試しください。`
- **zh-Hans** 简体中文: `无法连接 Beuk。没有任何更改；请重试。`

### `arcp.mailOff`

- **en** (source, Claude's): ARC email is not set up on this server ({reason}), so a campaign cannot start yet.
- **es** Español: `El correo de los ARC no está configurado en este servidor ({reason}), así que todavía no se puede iniciar una campaña.`
- **fr** Français: `L'e-mail des ARC n'est pas configuré sur ce serveur ({reason}) : une campagne ne peut donc pas encore commencer.`
- **de** Deutsch: `Die ARC-E-Mail ist auf diesem Server nicht eingerichtet ({reason}), daher kann noch keine Kampagne starten.`
- **it** Italiano: `L'email degli ARC non è configurata su questo server ({reason}), quindi non si può ancora avviare una campagna.`
- **pt** Português: `O e-mail dos ARC não está configurado neste servidor ({reason}), por isso ainda não é possível iniciar uma campanha.`
- **nl** Nederlands: `ARC-e-mail is op deze server niet ingesteld ({reason}), dus een campagne kan nog niet starten.`
- **pl** Polski: `Poczta ARC nie jest skonfigurowana na tym serwerze ({reason}), więc kampanii nie można jeszcze rozpocząć.`
- **ru** Русский: `Почта для ARC на этом сервере не настроена ({reason}), поэтому кампанию пока нельзя начать.`
- **tr** Türkçe: `Bu sunucuda ARC e-postası ayarlanmamış ({reason}), bu yüzden henüz bir kampanya başlatılamaz.`
- **ar** العربية: `بريد ARC غير مُعدّ على هذا الخادم ({reason})، لذا لا يمكن بدء حملة بعد.`
- **hi** हिन्दी: `इस सर्वर पर ARC ईमेल सेट नहीं है ({reason}), इसलिए अभी कोई अभियान शुरू नहीं हो सकता।`
- **mr** मराठी: `या सर्व्हरवर ARC ईमेल सेट केलेले नाही ({reason}), त्यामुळे अजून मोहीम सुरू करता येत नाही.`
- **ja** 日本語: `このサーバーではARC用のメールが設定されていません（{reason}）。そのため、まだキャンペーンを始められません。`
- **zh-Hans** 简体中文: `此服务器未设置 ARC 邮件（{reason}），所以暂时还不能开始活动。`

### `arcp.launch`

- **en** (source, Claude's): Launch date
- **es** Español: `Fecha de lanzamiento`
- **fr** Français: `Date de sortie`
- **de** Deutsch: `Erscheinungsdatum`
- **it** Italiano: `Data di uscita`
- **pt** Português: `Data de lançamento`
- **nl** Nederlands: `Verschijningsdatum`
- **pl** Polski: `Data premiery`
- **ru** Русский: `Дата выхода`
- **tr** Türkçe: `Çıkış tarihi`
- **ar** العربية: `تاريخ الإصدار`
- **hi** हिन्दी: `रिलीज़ की तारीख`
- **mr** मराठी: `प्रकाशनाची तारीख`
- **ja** 日本語: `発売日`
- **zh-Hans** 简体中文: `发售日期`

### `arcp.closes`

- **en** (source, Claude's): Sign-ups close
- **es** Español: `Cierre de inscripciones`
- **fr** Français: `Fin des inscriptions`
- **de** Deutsch: `Anmeldeschluss`
- **it** Italiano: `Chiusura iscrizioni`
- **pt** Português: `Fim das inscrições`
- **nl** Nederlands: `Aanmelden sluit`
- **pl** Polski: `Koniec zapisów`
- **ru** Русский: `Запись закрывается`
- **tr** Türkçe: `Kayıtların kapanışı`
- **ar** العربية: `إغلاق التسجيل`
- **hi** हिन्दी: `साइन अप बंद होने की तारीख`
- **mr** मराठी: `नोंदणी बंद होण्याची तारीख`
- **ja** 日本語: `申し込みの締め切り`
- **zh-Hans** 简体中文: `报名截止`

### `arcp.closesHint`

- **en** (source, Claude's): At the end of that day, in your time zone.
- **es** Español: `Al final de ese día, en tu zona horaria.`
- **fr** Français: `À la fin de ce jour-là, dans votre fuseau horaire.`
- **de** Deutsch: `Am Ende dieses Tages, in Ihrer Zeitzone.`
- **it** Italiano: `Alla fine di quel giorno, nel tuo fuso orario.`
- **pt** Português: `No fim desse dia, no seu fuso horário.`
- **nl** Nederlands: `Aan het eind van die dag, in uw tijdzone.`
- **pl** Polski: `Z końcem tego dnia, według lokalnej strefy czasowej.`
- **ru** Русский: `В конце этого дня, по вашему часовому поясу.`
- **tr** Türkçe: `O günün sonunda, sizin saat diliminizde.`
- **ar** العربية: `في نهاية ذلك اليوم، بحسب منطقتك الزمنية.`
- **hi** हिन्दी: `उस दिन के अंत में, आपके टाइम ज़ोन के हिसाब से।`
- **mr** मराठी: `त्या दिवसाच्या शेवटी, तुमच्या टाइम झोननुसार.`
- **ja** 日本語: `その日の終わり（お使いのタイムゾーン）。`
- **zh-Hans** 简体中文: `在那一天结束时，按你的时区。`

### `arcp.copies`

- **en** (source, Claude's): Copies (1 to 50)
- **es** Español: `Ejemplares (de 1 a 50)`
- **fr** Français: `Exemplaires (de 1 à 50)`
- **de** Deutsch: `Exemplare (1 bis 50)`
- **it** Italiano: `Copie (da 1 a 50)`
- **pt** Português: `Exemplares (de 1 a 50)`
- **nl** Nederlands: `Exemplaren (1 tot 50)`
- **pl** Polski: `Egzemplarze (od 1 do 50)`
- **ru** Русский: `Экземпляры (от 1 до 50)`
- **tr** Türkçe: `Kopya sayısı (1 ile 50 arası)`
- **ar** العربية: `النسخ (من 1 إلى 50)`
- **hi** हिन्दी: `प्रतियाँ (1 से 50)`
- **mr** मराठी: `प्रती (1 ते 50)`
- **ja** 日本語: `部数（1〜50）`
- **zh-Hans** 简体中文: `份数（1 到 50）`

### `arcp.copiesBad`

- **en** (source, Claude's): Choose a number of copies from 1 to 50.
- **es** Español: `Elige un número de ejemplares entre 1 y 50.`
- **fr** Français: `Choisissez un nombre d'exemplaires entre 1 et 50.`
- **de** Deutsch: `Wählen Sie eine Anzahl von Exemplaren zwischen 1 und 50.`
- **it** Italiano: `Scegli un numero di copie da 1 a 50.`
- **pt** Português: `Escolha um número de exemplares entre 1 e 50.`
- **nl** Nederlands: `Kies een aantal exemplaren van 1 tot 50.`
- **pl** Polski: `Wybierz liczbę egzemplarzy od 1 do 50.`
- **ru** Русский: `Выберите число экземпляров от 1 до 50.`
- **tr** Türkçe: `1 ile 50 arasında bir kopya sayısı seçin.`
- **ar** العربية: `اختر عدد نسخ من 1 إلى 50.`
- **hi** हिन्दी: `1 से 50 के बीच प्रतियों की संख्या चुनें।`
- **mr** मराठी: `1 ते 50 मधील प्रतींची संख्या निवडा.`
- **ja** 日本語: `部数は1から50の間で選んでください。`
- **zh-Hans** 简体中文: `请选择 1 到 50 之间的份数。`

### `arcp.joining`

- **en** (source, Claude's): Joining
- **es** Español: `Inscripción`
- **fr** Français: `Inscription`
- **de** Deutsch: `Teilnahme`
- **it** Italiano: `Iscrizione`
- **pt** Português: `Inscrição`
- **nl** Nederlands: `Aanmelden`
- **pl** Polski: `Zapisy`
- **ru** Русский: `Запись`
- **tr** Türkçe: `Katılım`
- **ar** العربية: `الانضمام`
- **hi** हिन्दी: `जुड़ने का तरीका`
- **mr** मराठी: `सहभागी होण्याची पद्धत`
- **ja** 日本語: `参加方法`
- **zh-Hans** 简体中文: `加入方式`

### `arcp.instant`

- **en** (source, Claude's): Instant: a reader who confirms their email gets a copy, while copies last
- **es** Español: `Inmediata: quien confirma su correo recibe un ejemplar, mientras queden`
- **fr** Français: `Immédiate : un lecteur qui confirme son e-mail reçoit un exemplaire, dans la limite des exemplaires disponibles`
- **de** Deutsch: `Sofort: Wer seine E-Mail-Adresse bestätigt, erhält ein Exemplar, solange der Vorrat reicht`
- **it** Italiano: `Immediata: chi conferma la propria email riceve una copia, fino a esaurimento`
- **pt** Português: `Imediata: quem confirma o e-mail recebe um exemplar, enquanto houver`
- **nl** Nederlands: `Direct: wie zijn e-mailadres bevestigt, krijgt een exemplaar, zolang de voorraad strekt`
- **pl** Polski: `Od razu: czytelnik, który potwierdzi e-mail, dostaje egzemplarz, dopóki starczy`
- **ru** Русский: `Сразу: читатель, подтвердивший адрес почты, получает экземпляр, пока они есть`
- **tr** Türkçe: `Anında: e-postasını doğrulayan okur, kopyalar tükenene kadar bir kopya alır`
- **ar** العربية: `فوري: القارئ الذي يؤكد بريده يحصل على نسخة ما دامت النسخ متوفرة`
- **hi** हिन्दी: `तुरंत: जो पाठक अपना ईमेल पक्का करता है, उसे एक प्रति मिलती है, जब तक प्रतियाँ बची हों`
- **mr** मराठी: `लगेच: जो वाचक आपला ईमेल पक्का करतो त्याला, प्रती शिल्लक असेपर्यंत, एक प्रत मिळते`
- **ja** 日本語: `すぐに：メールアドレスを確認した読者に、部数がある限り献本が届きます`
- **zh-Hans** 简体中文: `即时：确认邮箱的读者即可获得一份，送完为止`

### `arcp.approval`

- **en** (source, Claude's): I approve each reader
- **es** Español: `Apruebo a cada lector`
- **fr** Français: `J'approuve chaque lecteur`
- **de** Deutsch: `Ich nehme jeden Leser selbst an`
- **it** Italiano: `Approvo ogni lettore`
- **pt** Português: `Aprovo cada leitor`
- **nl** Nederlands: `Ik keur elke lezer goed`
- **pl** Polski: `Zatwierdzam każdego czytelnika`
- **ru** Русский: `Я одобряю каждого читателя`
- **tr** Türkçe: `Her okuru ben onaylarım`
- **ar** العربية: `أوافق على كل قارئ بنفسي`
- **hi** हिन्दी: `हर पाठक मेरी मंज़ूरी से जुड़े`
- **mr** मराठी: `प्रत्येक वाचक माझ्या मंजुरीने`
- **ja** 日本語: `読者を一人ずつ承認する`
- **zh-Hans** 简体中文: `由我逐一批准读者`

### `arcp.approvalHint`

- **en** (source, Claude's): Readers confirm their email and give a profile link (such as Goodreads or Amazon). You approve or decline each one; Beuk never opens the link.
- **es** Español: `Los lectores confirman su correo y dan un enlace a su perfil (por ejemplo, de Goodreads o Amazon). Tú apruebas o rechazas a cada uno; Beuk nunca abre el enlace.`
- **fr** Français: `Les lecteurs confirment leur e-mail et donnent un lien vers leur profil (Goodreads ou Amazon, par exemple). Vous approuvez ou refusez chacun d'eux ; Beuk n'ouvre jamais ce lien.`
- **de** Deutsch: `Leser bestätigen ihre E-Mail-Adresse und geben einen Profil-Link an (zum Beispiel bei Goodreads oder Amazon). Sie nehmen jeden an oder lehnen ihn ab; Beuk öffnet den Link nie.`
- **it** Italiano: `I lettori confermano la propria email e indicano un link al loro profilo (per esempio Goodreads o Amazon). Tu approvi o rifiuti ciascuno; Beuk non apre mai il link.`
- **pt** Português: `Os leitores confirmam o e-mail e indicam um link para o seu perfil (por exemplo, no Goodreads ou na Amazon). Aprova ou recusa cada um; o Beuk nunca abre o link.`
- **nl** Nederlands: `Lezers bevestigen hun e-mailadres en geven een link naar hun profiel (bijvoorbeeld op Goodreads of Amazon). U keurt elke lezer goed of wijst hem af; Beuk opent de link nooit.`
- **pl** Polski: `Czytelnicy potwierdzają e-mail i podają link do swojego profilu (np. w Goodreads lub Amazon). Każdego czytelnika zatwierdza się lub odrzuca ręcznie; Beuk nigdy nie otwiera tego linku.`
- **ru** Русский: `Читатели подтверждают адрес почты и указывают ссылку на свой профиль (например, на Goodreads или Amazon). Вы одобряете или отклоняете каждого; Beuk никогда не открывает эту ссылку.`
- **tr** Türkçe: `Okurlar e-postalarını doğrular ve bir profil bağlantısı verir (örneğin Goodreads veya Amazon). Her birini siz onaylar ya da reddedersiniz; Beuk bağlantıyı asla açmaz.`
- **ar** العربية: `يؤكد القرّاء بريدهم ويقدّمون رابط ملفهم الشخصي (مثل Goodreads أو Amazon). توافق على كل واحد منهم أو ترفضه؛ ولا يفتح Beuk الرابط أبدًا.`
- **hi** हिन्दी: `पाठक अपना ईमेल पक्का करते हैं और अपनी प्रोफ़ाइल का लिंक देते हैं (जैसे Goodreads या Amazon)। आप हर एक को मंज़ूरी देते हैं या मना करते हैं; Beuk वह लिंक कभी नहीं खोलता।`
- **mr** मराठी: `वाचक आपला ईमेल पक्का करतात आणि आपल्या प्रोफाइलची लिंक देतात (उदा. Goodreads किंवा Amazon). प्रत्येकाला तुम्ही मंजुरी देता किंवा नकार देता; Beuk ती लिंक कधीच उघडत नाही.`
- **ja** 日本語: `読者はメールアドレスを確認し、プロフィールのリンク（GoodreadsやAmazonなど）を入力します。一人ずつ承認するかお断りするかを選びます。Beukがそのリンクを開くことはありません。`
- **zh-Hans** 简体中文: `读者确认邮箱，并提供个人主页链接（例如 Goodreads 或 Amazon）。你逐一批准或拒绝；Beuk 从不打开这个链接。`

### `arcp.stamp`

- **en** (source, fixed by the plan/spec): Each copy names its reader. That deters sharing; it cannot stop a determined pirate.
- **es** Español: `Cada ejemplar lleva el nombre de su lector. Eso disuade de compartirlo; no puede detener a un pirata decidido.`
- **fr** Français: `Chaque exemplaire porte le nom de son lecteur. Cela dissuade de le partager ; cela ne peut pas arrêter un pirate déterminé.`
- **de** Deutsch: `Jedes Exemplar nennt seinen Leser. Das schreckt vom Weitergeben ab; einen entschlossenen Raubkopierer kann es nicht aufhalten.`
- **it** Italiano: `Ogni copia porta il nome del suo lettore. Questo scoraggia la condivisione; non può fermare un pirata determinato.`
- **pt** Português: `Cada exemplar tem o nome do seu leitor. Isso desencoraja a partilha; não consegue travar um pirata determinado.`
- **nl** Nederlands: `Elk exemplaar draagt de naam van de lezer. Dat ontmoedigt delen; een vastberaden piraat houdt het niet tegen.`
- **pl** Polski: `W każdym egzemplarzu jest imię jego czytelnika. To zniechęca do udostępniania; nie powstrzyma zdeterminowanego pirata.`
- **ru** Русский: `В каждом экземпляре указано имя его читателя. Это удерживает от распространения; решительного пирата это не остановит.`
- **tr** Türkçe: `Her kopyada okurunun adı yazar. Bu, paylaşmayı caydırır; kararlı bir korsanı durduramaz.`
- **ar** العربية: `تحمل كل نسخة اسم قارئها. هذا يردع عن مشاركتها؛ لكنه لا يستطيع إيقاف قرصان مصمّم.`
- **hi** हिन्दी: `हर प्रति पर उसके पाठक का नाम होता है। इससे शेयर करने से लोग रुकते हैं; पर पक्के इरादे वाले पाइरेट को यह नहीं रोक सकता।`
- **mr** मराठी: `प्रत्येक प्रतीवर तिच्या वाचकाचे नाव असते. त्यामुळे शेअर करण्याला आळा बसतो; पण ठाम निश्चय केलेल्या पायरेटला ते थांबवू शकत नाही.`
- **ja** 日本語: `献本にはそれぞれ読者の名前が入ります。共有を思いとどまらせることはできますが、意志の固い海賊版の作り手は止められません。`
- **zh-Hans** 简体中文: `每一份都写有读者的名字。这能阻止随意分享，但挡不住铁了心的盗版者。`

### `arcp.noReview`

- **en** (source, fixed by the plan/spec): Copies are free. Readers are never asked for a review; if they'd like to review it, that's their choice.
- **es** Español: `Los ejemplares son gratis. Nunca se pide una reseña a los lectores; si quieren reseñarlo, es su decisión.`
- **fr** Français: `Les exemplaires sont gratuits. On ne demande jamais d'avis aux lecteurs ; s'ils souhaitent en donner un, c'est leur choix.`
- **de** Deutsch: `Die Exemplare sind kostenlos. Leser werden nie um eine Rezension gebeten; ob sie eine schreiben möchten, entscheiden sie selbst.`
- **it** Italiano: `Le copie sono gratuite. Ai lettori non viene mai chiesta una recensione; se vogliono recensirlo, è una loro scelta.`
- **pt** Português: `Os exemplares são gratuitos. Nunca se pede uma crítica aos leitores; se quiserem escrever uma, a escolha é deles.`
- **nl** Nederlands: `De exemplaren zijn gratis. Lezers wordt nooit om een recensie gevraagd; of ze er een willen schrijven, kiezen ze zelf.`
- **pl** Polski: `Egzemplarze są bezpłatne. Czytelników nigdy nie prosi się o recenzję; jeśli zechcą ją napisać, to ich wybór.`
- **ru** Русский: `Экземпляры бесплатны. У читателей никогда не просят отзыв; если они захотят его написать, это их выбор.`
- **tr** Türkçe: `Kopyalar ücretsizdir. Okurlardan asla yorum istenmez; yorum yazmak isterlerse bu onların seçimidir.`
- **ar** العربية: `النسخ مجانية. لا يُطلب من القرّاء أبدًا كتابة مراجعة؛ وإن رغبوا في مراجعته، فذلك اختيارهم.`
- **hi** हिन्दी: `प्रतियाँ मुफ़्त हैं। पाठकों से कभी रिव्यू नहीं माँगा जाता; अगर वे रिव्यू लिखना चाहें, तो यह उनकी मर्ज़ी है।`
- **mr** मराठी: `प्रती मोफत आहेत. वाचकांना कधीही परीक्षण मागितले जात नाही; त्यांना परीक्षण लिहायचे असेल, तर ती त्यांची निवड आहे.`
- **ja** 日本語: `献本は無料です。読者にレビューを頼むことはありません。レビューを書くかどうかは読者が決めることです。`
- **zh-Hans** 简体中文: `这些书是免费的。读者从不会被要求写书评；如果他们愿意评论，那是他们自己的选择。`

### `arcp.start`

- **en** (source, Claude's): Start the ARC
- **es** Español: `Iniciar el ARC`
- **fr** Français: `Lancer l'ARC`
- **de** Deutsch: `Das ARC starten`
- **it** Italiano: `Avvia l'ARC`
- **pt** Português: `Iniciar o ARC`
- **nl** Nederlands: `De ARC starten`
- **pl** Polski: `Uruchom ARC`
- **ru** Русский: `Начать ARC`
- **tr** Türkçe: `ARC'yi başlat`
- **ar** العربية: `ابدأ الحملة`
- **hi** हिन्दी: `ARC अभियान शुरू करें`
- **mr** मराठी: `ARC मोहीम सुरू करा`
- **ja** 日本語: `ARCを開始`
- **zh-Hans** 简体中文: `开始 ARC 活动`

### `arcp.building`

- **en** (source, Claude's): Building your book's EPUB once, for every reader. This can take a minute.
- **es** Español: `Creando el EPUB de tu libro una sola vez, para todos los lectores. Puede tardar un minuto.`
- **fr** Français: `Création de l'EPUB de votre livre, une seule fois pour tous les lecteurs. Cela peut prendre une minute.`
- **de** Deutsch: `Das EPUB Ihres Buchs wird einmal für alle Leser erstellt. Das kann eine Minute dauern.`
- **it** Italiano: `Creazione dell'EPUB del tuo libro, una volta sola per tutti i lettori. Può richiedere un minuto.`
- **pt** Português: `A criar o EPUB do seu livro uma única vez, para todos os leitores. Pode demorar um minuto.`
- **nl** Nederlands: `Het EPUB van uw boek wordt één keer gemaakt, voor alle lezers. Dit kan een minuut duren.`
- **pl** Polski: `Tworzenie pliku EPUB książki, raz dla wszystkich czytelników. To może potrwać minutę.`
- **ru** Русский: `Создаём EPUB вашей книги один раз для всех читателей. Это может занять минуту.`
- **tr** Türkçe: `Kitabınızın EPUB'ı tüm okurlar için bir kez oluşturuluyor. Bu bir dakika sürebilir.`
- **ar** العربية: `يجري إنشاء ملف EPUB لكتابك مرة واحدة لكل القرّاء. قد يستغرق ذلك دقيقة.`
- **hi** हिन्दी: `सभी पाठकों के लिए आपकी किताब का EPUB एक बार बनाया जा रहा है। इसमें एक मिनट लग सकता है।`
- **mr** मराठी: `सर्व वाचकांसाठी तुमच्या पुस्तकाचे EPUB एकदाच तयार होत आहे. याला एक मिनिट लागू शकतो.`
- **ja** 日本語: `すべての読者のために、この本のEPUBを一度だけ作成しています。1分ほどかかることがあります。`
- **zh-Hans** 简体中文: `正在为所有读者一次性生成这本书的 EPUB。这可能需要一分钟。`

### `arcp.link`

- **en** (source, Claude's): Signup link
- **es** Español: `Enlace de inscripción`
- **fr** Français: `Lien d'inscription`
- **de** Deutsch: `Anmelde-Link`
- **it** Italiano: `Link di iscrizione`
- **pt** Português: `Link de inscrição`
- **nl** Nederlands: `Aanmeldlink`
- **pl** Polski: `Link do zapisów`
- **ru** Русский: `Ссылка для записи`
- **tr** Türkçe: `Kayıt bağlantısı`
- **ar** العربية: `رابط التسجيل`
- **hi** हिन्दी: `साइन अप लिंक`
- **mr** मराठी: `नोंदणीची लिंक`
- **ja** 日本語: `申し込みリンク`
- **zh-Hans** 简体中文: `报名链接`

### `arcp.copy`

- **en** (source, Claude's): Copy
- **es** Español: `Copiar`
- **fr** Français: `Copier`
- **de** Deutsch: `Kopieren`
- **it** Italiano: `Copia`
- **pt** Português: `Copiar`
- **nl** Nederlands: `Kopiëren`
- **pl** Polski: `Kopiuj`
- **ru** Русский: `Копировать`
- **tr** Türkçe: `Kopyala`
- **ar** العربية: `انسخ`
- **hi** हिन्दी: `कॉपी करें`
- **mr** मराठी: `कॉपी करा`
- **ja** 日本語: `コピー`
- **zh-Hans** 简体中文: `复制`

### `arcp.copied`

- **en** (source, Claude's): Copied
- **es** Español: `Copiado`
- **fr** Français: `Copié`
- **de** Deutsch: `Kopiert`
- **it** Italiano: `Copiato`
- **pt** Português: `Copiado`
- **nl** Nederlands: `Gekopieerd`
- **pl** Polski: `Skopiowano`
- **ru** Русский: `Скопировано`
- **tr** Türkçe: `Kopyalandı`
- **ar** العربية: `نُسخ`
- **hi** हिन्दी: `कॉपी हो गया`
- **mr** मराठी: `कॉपी झाले`
- **ja** 日本語: `コピーしました`
- **zh-Hans** 简体中文: `已复制`

### `arcp.unlisted`

- **en** (source, Claude's): Unlisted: Beuk lists it nowhere and asks search engines not to index it. Anyone who has the link can sign up.
- **es** Español: `No listado: Beuk no lo muestra en ningún sitio y pide a los buscadores que no lo indexen. Cualquiera que tenga el enlace puede apuntarse.`
- **fr** Français: `Non répertorié : Beuk ne l'affiche nulle part et demande aux moteurs de recherche de ne pas l'indexer. Toute personne qui a le lien peut s'inscrire.`
- **de** Deutsch: `Nicht gelistet: Beuk zeigt ihn nirgends an und bittet Suchmaschinen, ihn nicht zu indexieren. Wer den Link hat, kann sich anmelden.`
- **it** Italiano: `Non elencato: Beuk non lo mostra da nessuna parte e chiede ai motori di ricerca di non indicizzarlo. Chiunque abbia il link può iscriversi.`
- **pt** Português: `Não listado: o Beuk não o mostra em lado nenhum e pede aos motores de pesquisa que não o indexem. Qualquer pessoa que tenha o link pode inscrever-se.`
- **nl** Nederlands: `Niet openbaar: Beuk toont hem nergens en vraagt zoekmachines hem niet te indexeren. Iedereen die de link heeft, kan zich aanmelden.`
- **pl** Polski: `Niepubliczny: Beuk nigdzie go nie pokazuje i prosi wyszukiwarki, aby go nie indeksowały. Każdy, kto ma ten link, może się zapisać.`
- **ru** Русский: `Не опубликована: Beuk нигде её не показывает и просит поисковые системы не индексировать её. Записаться может любой, у кого есть ссылка.`
- **tr** Türkçe: `Listelenmiyor: Beuk onu hiçbir yerde göstermez ve arama motorlarından dizine eklememelerini ister. Bağlantıya sahip olan herkes kaydolabilir.`
- **ar** العربية: `غير مُدرج: لا يعرضه Beuk في أي مكان ويطلب من محركات البحث عدم فهرسته. يمكن لأي شخص لديه الرابط أن يسجّل.`
- **hi** हिन्दी: `बिना-सूचीबद्ध: Beuk इसे कहीं नहीं दिखाता और सर्च इंजनों से इसे इंडेक्स न करने को कहता है। जिसके पास भी लिंक है, वह साइन अप कर सकता है।`
- **mr** मराठी: `यादीत नसलेली: Beuk ती कुठेही दाखवत नाही आणि सर्च इंजिनना ती इंडेक्स न करण्यास सांगते. ज्याच्याकडे लिंक आहे तो कोणीही नोंदणी करू शकतो.`
- **ja** 日本語: `非公開：Beukはこのリンクをどこにも表示せず、検索エンジンにもインデックスしないよう求めます。リンクを知っている人なら誰でも申し込めます。`
- **zh-Hans** 简体中文: `不公开：Beuk 不在任何地方列出它，并要求搜索引擎不要收录。任何拿到链接的人都可以报名。`

### `arcp.newLink`

- **en** (source, Claude's): Make a new signup link
- **es** Español: `Crear un enlace de inscripción nuevo`
- **fr** Français: `Créer un nouveau lien d'inscription`
- **de** Deutsch: `Neuen Anmelde-Link erstellen`
- **it** Italiano: `Crea un nuovo link di iscrizione`
- **pt** Português: `Criar um novo link de inscrição`
- **nl** Nederlands: `Een nieuwe aanmeldlink maken`
- **pl** Polski: `Utwórz nowy link do zapisów`
- **ru** Русский: `Создать новую ссылку для записи`
- **tr** Türkçe: `Yeni kayıt bağlantısı oluştur`
- **ar** العربية: `أنشئ رابط تسجيل جديدًا`
- **hi** हिन्दी: `नया साइन अप लिंक बनाएँ`
- **mr** मराठी: `नवीन नोंदणीची लिंक तयार करा`
- **ja** 日本語: `新しい申し込みリンクを作成`
- **zh-Hans** 简体中文: `创建新的报名链接`

### `arcp.claimedN`

- **en** (source, Claude's): Claimed: {n} of {max}
- **es** Español: `Reclamados: {n} de {max}`
- **fr** Français: `Réclamés : {n} sur {max}`
- **de** Deutsch: `Vergeben: {n} von {max}`
- **it** Italiano: `Assegnate: {n} su {max}`
- **pt** Português: `Atribuídos: {n} de {max}`
- **nl** Nederlands: `Geclaimd: {n} van {max}`
- **pl** Polski: `Odebrane: {n} z {max}`
- **ru** Русский: `Получено: {n} из {max}`
- **tr** Türkçe: `Alınan: {n} / {max}`
- **ar** العربية: `النسخ المأخوذة: {n} من {max}`
- **hi** हिन्दी: `ली गई प्रतियाँ: {max} में से {n}`
- **mr** मराठी: `घेतलेल्या प्रती: {max} पैकी {n}`
- **ja** 日本語: `受け取り済み：{n} / {max}`
- **zh-Hans** 简体中文: `已领取：{n} / {max}`

### `arcp.pendingN`

- **en** (source, Claude's): Waiting for you: {n}
- **es** Español: `Esperando tu respuesta: {n}`
- **fr** Français: `En attente de votre réponse : {n}`
- **de** Deutsch: `Warten auf Sie: {n}`
- **it** Italiano: `In attesa di te: {n}`
- **pt** Português: `À espera da sua resposta: {n}`
- **nl** Nederlands: `Wachten op u: {n}`
- **pl** Polski: `Czekają na decyzję: {n}`
- **ru** Русский: `Ждут вашего решения: {n}`
- **tr** Türkçe: `Onayınızı bekleyen: {n}`
- **ar** العربية: `بانتظار قرارك: {n}`
- **hi** हिन्दी: `आपके फ़ैसले का इंतज़ार: {n}`
- **mr** मराठी: `तुमच्या निर्णयाची वाट: {n}`
- **ja** 日本語: `承認待ち：{n}`
- **zh-Hans** 简体中文: `等你处理：{n}`

### `arcp.launchOn`

- **en** (source, Claude's): Launch: {date}
- **es** Español: `Lanzamiento: {date}`
- **fr** Français: `Sortie : {date}`
- **de** Deutsch: `Erscheinen: {date}`
- **it** Italiano: `Uscita: {date}`
- **pt** Português: `Lançamento: {date}`
- **nl** Nederlands: `Verschijning: {date}`
- **pl** Polski: `Premiera: {date}`
- **ru** Русский: `Выход: {date}`
- **tr** Türkçe: `Çıkış: {date}`
- **ar** العربية: `الإصدار: {date}`
- **hi** हिन्दी: `रिलीज़: {date}`
- **mr** मराठी: `प्रकाशन: {date}`
- **ja** 日本語: `発売：{date}`
- **zh-Hans** 简体中文: `发售：{date}`

### `arcp.closesOn`

- **en** (source, Claude's): Sign-ups close: {date}
- **es** Español: `Las inscripciones cierran: {date}`
- **fr** Français: `Fin des inscriptions : {date}`
- **de** Deutsch: `Anmeldeschluss: {date}`
- **it** Italiano: `Le iscrizioni chiudono: {date}`
- **pt** Português: `As inscrições fecham: {date}`
- **nl** Nederlands: `Aanmelden sluit: {date}`
- **pl** Polski: `Koniec zapisów: {date}`
- **ru** Русский: `Запись закрывается: {date}`
- **tr** Türkçe: `Kayıtlar kapanıyor: {date}`
- **ar** العربية: `يُغلق التسجيل: {date}`
- **hi** हिन्दी: `साइन अप बंद: {date}`
- **mr** मराठी: `नोंदणी बंद: {date}`
- **ja** 日本語: `申し込み締め切り：{date}`
- **zh-Hans** 简体中文: `报名截止：{date}`

### `arcp.holders`

- **en** (source, Claude's): Readers hold {label} ({n})
- **es** Español: `Los lectores tienen {label} ({n})`
- **fr** Français: `Les lecteurs ont {label} ({n})`
- **de** Deutsch: `Leser haben {label} ({n})`
- **it** Italiano: `I lettori hanno {label} ({n})`
- **pt** Português: `Os leitores têm {label} ({n})`
- **nl** Nederlands: `Lezers hebben {label} ({n})`
- **pl** Polski: `Czytelnicy mają {label} ({n})`
- **ru** Русский: `У читателей {label} ({n})`
- **tr** Türkçe: `Okurlardaki sürüm: {label} ({n})`
- **ar** العربية: `لدى القرّاء {label} ({n})`
- **hi** हिन्दी: `पाठकों के पास {label} ({n})`
- **mr** मराठी: `वाचकांकडे {label} ({n})`
- **ja** 日本語: `読者の手元の版：{label}（{n}）`
- **zh-Hans** 简体中文: `读者手中的版本：{label}（{n}）`

### `arcp.modeInstant`

- **en** (source, Claude's): Joining: instant
- **es** Español: `Inscripción: inmediata`
- **fr** Français: `Inscription : immédiate`
- **de** Deutsch: `Teilnahme: sofort`
- **it** Italiano: `Iscrizione: immediata`
- **pt** Português: `Inscrição: imediata`
- **nl** Nederlands: `Aanmelden: direct`
- **pl** Polski: `Zapisy: od razu`
- **ru** Русский: `Запись: сразу`
- **tr** Türkçe: `Katılım: anında`
- **ar** العربية: `الانضمام: فوري`
- **hi** हिन्दी: `जुड़ने का तरीका: तुरंत`
- **mr** मराठी: `सहभागी होण्याची पद्धत: लगेच`
- **ja** 日本語: `参加方法：すぐに`
- **zh-Hans** 简体中文: `加入方式：即时`

### `arcp.modeApproval`

- **en** (source, Claude's): Joining: you approve each reader
- **es** Español: `Inscripción: tú apruebas a cada lector`
- **fr** Français: `Inscription : vous approuvez chaque lecteur`
- **de** Deutsch: `Teilnahme: Sie nehmen jeden Leser selbst an`
- **it** Italiano: `Iscrizione: approvi tu ogni lettore`
- **pt** Português: `Inscrição: aprova cada leitor`
- **nl** Nederlands: `Aanmelden: u keurt elke lezer goed`
- **pl** Polski: `Zapisy: każdy czytelnik zatwierdzany ręcznie`
- **ru** Русский: `Запись: вы одобряете каждого читателя`
- **tr** Türkçe: `Katılım: her okuru siz onaylarsınız`
- **ar** العربية: `الانضمام: توافق على كل قارئ بنفسك`
- **hi** हिन्दी: `जुड़ने का तरीका: हर पाठक को आप मंज़ूरी देते हैं`
- **mr** मराठी: `सहभागी होण्याची पद्धत: प्रत्येक वाचकाला तुम्ही मंजुरी देता`
- **ja** 日本語: `参加方法：読者を一人ずつ承認`
- **zh-Hans** 简体中文: `加入方式：由你逐一批准`

### `arcp.readersH`

- **en** (source, Claude's): Readers
- **es** Español: `Lectores`
- **fr** Français: `Lecteurs`
- **de** Deutsch: `Leser`
- **it** Italiano: `Lettori`
- **pt** Português: `Leitores`
- **nl** Nederlands: `Lezers`
- **pl** Polski: `Czytelnicy`
- **ru** Русский: `Читатели`
- **tr** Türkçe: `Okurlar`
- **ar** العربية: `القرّاء`
- **hi** हिन्दी: `पाठक`
- **mr** मराठी: `वाचक`
- **ja** 日本語: `読者`
- **zh-Hans** 简体中文: `读者`

### `arcp.noReaders`

- **en** (source, Claude's): No reader has signed up yet.
- **es** Español: `Todavía no se ha apuntado ningún lector.`
- **fr** Français: `Aucun lecteur ne s'est encore inscrit.`
- **de** Deutsch: `Noch hat sich kein Leser angemeldet.`
- **it** Italiano: `Nessun lettore si è ancora iscritto.`
- **pt** Português: `Ainda nenhum leitor se inscreveu.`
- **nl** Nederlands: `Er heeft zich nog geen lezer aangemeld.`
- **pl** Polski: `Nikt jeszcze się nie zapisał.`
- **ru** Русский: `Пока никто не записался.`
- **tr** Türkçe: `Henüz kaydolan okur yok.`
- **ar** العربية: `لم يسجّل أي قارئ بعد.`
- **hi** हिन्दी: `अभी तक किसी पाठक ने साइन अप नहीं किया है।`
- **mr** मराठी: `अजून कोणत्याही वाचकाने नोंदणी केलेली नाही.`
- **ja** 日本語: `まだ申し込んだ読者はいません。`
- **zh-Hans** 简体中文: `还没有读者报名。`

### `arcp.stPending`

- **en** (source, Claude's): Waiting
- **es** Español: `Esperando`
- **fr** Français: `En attente`
- **de** Deutsch: `Wartet`
- **it** Italiano: `In attesa`
- **pt** Português: `À espera`
- **nl** Nederlands: `Wacht`
- **pl** Polski: `Czeka`
- **ru** Русский: `Ждёт`
- **tr** Türkçe: `Bekliyor`
- **ar** العربية: `بالانتظار`
- **hi** हिन्दी: `इंतज़ार में`
- **mr** मराठी: `वाट पाहत आहे`
- **ja** 日本語: `承認待ち`
- **zh-Hans** 简体中文: `等待中`

### `arcp.stClaimed`

- **en** (source, Claude's): Has a copy
- **es** Español: `Tiene un ejemplar`
- **fr** Français: `A un exemplaire`
- **de** Deutsch: `Hat ein Exemplar`
- **it** Italiano: `Ha una copia`
- **pt** Português: `Tem um exemplar`
- **nl** Nederlands: `Heeft een exemplaar`
- **pl** Polski: `Ma egzemplarz`
- **ru** Русский: `Есть экземпляр`
- **tr** Türkçe: `Kopyası var`
- **ar** العربية: `لديه نسخة`
- **hi** हिन्दी: `प्रति मिल गई`
- **mr** मराठी: `प्रत मिळाली`
- **ja** 日本語: `献本あり`
- **zh-Hans** 简体中文: `已有一份`

### `arcp.stClosed`

- **en** (source, Claude's): Copy closed
- **es** Español: `Ejemplar cerrado`
- **fr** Français: `Exemplaire fermé`
- **de** Deutsch: `Exemplar geschlossen`
- **it** Italiano: `Copia chiusa`
- **pt** Português: `Exemplar fechado`
- **nl** Nederlands: `Exemplaar gesloten`
- **pl** Polski: `Egzemplarz zamknięty`
- **ru** Русский: `Экземпляр закрыт`
- **tr** Türkçe: `Kopya kapatıldı`
- **ar** العربية: `أُغلقت النسخة`
- **hi** हिन्दी: `प्रति बंद`
- **mr** मराठी: `प्रत बंद`
- **ja** 日本語: `献本を閉じました`
- **zh-Hans** 简体中文: `已关闭`

### `arcp.stDeclined`

- **en** (source, Claude's): Declined
- **es** Español: `Rechazado`
- **fr** Français: `Refusé`
- **de** Deutsch: `Abgelehnt`
- **it** Italiano: `Rifiutato`
- **pt** Português: `Recusado`
- **nl** Nederlands: `Afgewezen`
- **pl** Polski: `Odrzucony`
- **ru** Русский: `Отклонён`
- **tr** Türkçe: `Reddedildi`
- **ar** العربية: `مرفوض`
- **hi** हिन्दी: `मना किया गया`
- **mr** मराठी: `नकार दिला`
- **ja** 日本語: `お断り済み`
- **zh-Hans** 简体中文: `已拒绝`

### `arcp.profile`

- **en** (source, Claude's): Profile link, as the reader typed it (Beuk does not open it): {link}
- **es** Español: `Enlace al perfil, tal como lo escribió el lector (Beuk no lo abre): {link}`
- **fr** Français: `Lien du profil, tel que le lecteur l'a saisi (Beuk ne l'ouvre pas) : {link}`
- **de** Deutsch: `Profil-Link, wie der Leser ihn eingegeben hat (Beuk öffnet ihn nicht): {link}`
- **it** Italiano: `Link al profilo, come l'ha scritto il lettore (Beuk non lo apre): {link}`
- **pt** Português: `Link do perfil, tal como o leitor o escreveu (o Beuk não o abre): {link}`
- **nl** Nederlands: `Profiellink, zoals de lezer hem typte (Beuk opent hem niet): {link}`
- **pl** Polski: `Link do profilu, tak jak wpisał go czytelnik (Beuk go nie otwiera): {link}`
- **ru** Русский: `Ссылка на профиль, как её ввёл читатель (Beuk её не открывает): {link}`
- **tr** Türkçe: `Profil bağlantısı, okurun yazdığı gibi (Beuk onu açmaz): {link}`
- **ar** العربية: `رابط الملف الشخصي كما كتبه القارئ (لا يفتحه Beuk): {link}`
- **hi** हिन्दी: `प्रोफ़ाइल लिंक, जैसा पाठक ने लिखा (Beuk इसे नहीं खोलता): {link}`
- **mr** मराठी: `प्रोफाइलची लिंक, वाचकाने लिहिल्याप्रमाणे (Beuk ती उघडत नाही): {link}`
- **ja** 日本語: `プロフィールのリンク（読者が入力したまま。Beukは開きません）：{link}`
- **zh-Hans** 简体中文: `个人主页链接，按读者输入的原样显示（Beuk 不会打开）：{link}`

### `arcp.approve`

- **en** (source, Claude's): Approve
- **es** Español: `Aprobar`
- **fr** Français: `Approuver`
- **de** Deutsch: `Annehmen`
- **it** Italiano: `Approva`
- **pt** Português: `Aprovar`
- **nl** Nederlands: `Goedkeuren`
- **pl** Polski: `Zatwierdź`
- **ru** Русский: `Одобрить`
- **tr** Türkçe: `Onayla`
- **ar** العربية: `وافق`
- **hi** हिन्दी: `मंज़ूरी दें`
- **mr** मराठी: `मंजुरी द्या`
- **ja** 日本語: `承認`
- **zh-Hans** 简体中文: `批准`

### `arcp.decline`

- **en** (source, Claude's): Decline
- **es** Español: `Rechazar`
- **fr** Français: `Refuser`
- **de** Deutsch: `Ablehnen`
- **it** Italiano: `Rifiuta`
- **pt** Português: `Recusar`
- **nl** Nederlands: `Afwijzen`
- **pl** Polski: `Odrzuć`
- **ru** Русский: `Отклонить`
- **tr** Türkçe: `Reddet`
- **ar** العربية: `ارفض`
- **hi** हिन्दी: `मना करें`
- **mr** मराठी: `नकार द्या`
- **ja** 日本語: `お断りする`
- **zh-Hans** 简体中文: `拒绝`

### `arcp.revoke`

- **en** (source, Claude's): Close this copy
- **es** Español: `Cerrar este ejemplar`
- **fr** Français: `Fermer cet exemplaire`
- **de** Deutsch: `Dieses Exemplar schließen`
- **it** Italiano: `Chiudi questa copia`
- **pt** Português: `Fechar este exemplar`
- **nl** Nederlands: `Dit exemplaar sluiten`
- **pl** Polski: `Zamknij ten egzemplarz`
- **ru** Русский: `Закрыть этот экземпляр`
- **tr** Türkçe: `Bu kopyayı kapat`
- **ar** العربية: `أغلق هذه النسخة`
- **hi** हिन्दी: `यह प्रति बंद करें`
- **mr** मराठी: `ही प्रत बंद करा`
- **ja** 日本語: `この献本を閉じる`
- **zh-Hans** 简体中文: `关闭这份`

### `arcp.revokeConfirm`

- **en** (source, Claude's; changed by the final fix wave): Close the copy of {name} ({email})? Their link stops working and is never reopened. A copy they already downloaded stays on their device.
- **es** Español: `¿Cerrar el ejemplar de {name} ({email})? Su enlace deja de funcionar y nunca se vuelve a abrir. Un ejemplar que ya haya descargado se queda en su dispositivo.`
- **fr** Français: `Fermer l'exemplaire de {name} ({email}) ? Son lien cesse de fonctionner et n'est jamais rouvert. Un exemplaire déjà téléchargé reste sur son appareil.`
- **de** Deutsch: `Das Exemplar von {name} ({email}) schließen? Der Link funktioniert dann nicht mehr und wird nie wieder geöffnet. Ein bereits heruntergeladenes Exemplar bleibt auf dem Gerät.`
- **it** Italiano: `Chiudere la copia di {name} ({email})? Il suo link smette di funzionare e non viene mai riaperto. Una copia già scaricata resta sul suo dispositivo.`
- **pt** Português: `Fechar o exemplar de {name} ({email})? O link deixa de funcionar e nunca é reaberto. Um exemplar já descarregado fica no dispositivo.`
- **nl** Nederlands: `Het exemplaar van {name} ({email}) sluiten? De link werkt dan niet meer en wordt nooit heropend. Een exemplaar dat al is gedownload, blijft op het apparaat.`
- **pl** Polski: `Zamknąć egzemplarz: {name} ({email})? Link przestanie działać i nigdy nie zostanie ponownie otwarty. Egzemplarz, który został już pobrany, zostaje na urządzeniu.`
- **ru** Русский: `Закрыть экземпляр: {name} ({email})? Ссылка перестанет работать и больше никогда не откроется. Уже скачанный экземпляр останется на устройстве.`
- **tr** Türkçe: `{name} ({email}) için kopya kapatılsın mı? Bağlantısı çalışmayı bırakır ve bir daha asla açılmaz. Zaten indirilmiş bir kopya cihazda kalır.`
- **ar** العربية: `أتريد إغلاق نسخة {name} ({email})؟ يتوقف الرابط عن العمل ولا يُعاد فتحه أبدًا. أما النسخة التي نُزّلت بالفعل فتبقى على الجهاز.`
- **hi** हिन्दी: `{name} ({email}) की प्रति बंद करें? उनका लिंक काम करना बंद कर देगा और फिर कभी नहीं खुलेगा। जो प्रति वे पहले ही डाउनलोड कर चुके हैं, वह उनके डिवाइस पर रहेगी।`
- **mr** मराठी: `{name} ({email}) यांची प्रत बंद करायची? त्यांची लिंक काम करणे थांबवेल आणि पुन्हा कधीच उघडणार नाही. त्यांनी आधीच डाउनलोड केलेली प्रत त्यांच्या डिव्हाइसवर राहील.`
- **ja** 日本語: `{name}（{email}）さんの献本を閉じますか？リンクは使えなくなり、二度と再開されません。すでにダウンロードされた献本は読者の端末に残ります。`
- **zh-Hans** 简体中文: `要关闭 {name}（{email}）的这份书吗？其链接将失效，且永远不会重新开放。读者已下载的那份会留在其设备上。`

### `arcp.mailStopped`

- **en** (source, Claude's): Asked for no more email from you
- **es** Español: `Pidió no recibir más correos tuyos`
- **fr** Français: `A demandé à ne plus recevoir vos e-mails`
- **de** Deutsch: `Möchte keine E-Mails mehr von Ihnen`
- **it** Italiano: `Ha chiesto di non ricevere più tue email`
- **pt** Português: `Pediu para não receber mais e-mails seus`
- **nl** Nederlands: `Wil geen e-mail meer van u`
- **pl** Polski: `Poprosił o brak kolejnych e-maili od autora`
- **ru** Русский: `Попросил больше не присылать ему ваши письма`
- **tr** Türkçe: `Sizden artık e-posta istemiyor`
- **ar** العربية: `طلب ألّا يتلقى منك بريدًا بعد الآن`
- **hi** हिन्दी: `आपसे और ईमेल न भेजने को कहा है`
- **mr** मराठी: `तुमच्याकडून आणखी ईमेल नको असे सांगितले आहे`
- **ja** 日本語: `あなたからのメールを今後受け取らないよう希望しています`
- **zh-Hans** 简体中文: `已要求不再收到你的邮件`

### `arcp.notSent`

- **en** (source, Claude's): Done, but the email to this reader was not sent: {detail}
- **es** Español: `Hecho, pero el correo a este lector no se envió: {detail}`
- **fr** Français: `C'est fait, mais l'e-mail à ce lecteur n'a pas été envoyé : {detail}`
- **de** Deutsch: `Erledigt, aber die E-Mail an diesen Leser wurde nicht gesendet: {detail}`
- **it** Italiano: `Fatto, ma l'email a questo lettore non è stata inviata: {detail}`
- **pt** Português: `Feito, mas o e-mail para este leitor não foi enviado: {detail}`
- **nl** Nederlands: `Gedaan, maar de e-mail aan deze lezer is niet verstuurd: {detail}`
- **pl** Polski: `Gotowe, ale e-mail do tego czytelnika nie został wysłany: {detail}`
- **ru** Русский: `Готово, но письмо этому читателю не отправлено: {detail}`
- **tr** Türkçe: `Yapıldı, ancak bu okura e-posta gönderilmedi: {detail}`
- **ar** العربية: `تمّ، لكن البريد إلى هذا القارئ لم يُرسَل: {detail}`
- **hi** हिन्दी: `हो गया, पर इस पाठक को ईमेल नहीं भेजा गया: {detail}`
- **mr** मराठी: `झाले, पण या वाचकाला ईमेल पाठवला गेला नाही: {detail}`
- **ja** 日本語: `完了しましたが、この読者へのメールは送信されませんでした：{detail}`
- **zh-Hans** 简体中文: `已完成，但给这位读者的邮件没有发出：{detail}`

### `arcp.suppressedOwner`

- **en** (source, Claude's): This reader asked for no more email from you, so no copy can be sent to them. Decline them instead.
- **es** Español: `Este lector pidió no recibir más correos tuyos, así que no se le puede enviar un ejemplar. Recházalo en su lugar.`
- **fr** Français: `Ce lecteur a demandé à ne plus recevoir vos e-mails : aucun exemplaire ne peut lui être envoyé. Refusez-le plutôt.`
- **de** Deutsch: `Dieser Leser möchte keine E-Mails mehr von Ihnen, daher kann ihm kein Exemplar geschickt werden. Lehnen Sie ihn stattdessen ab.`
- **it** Italiano: `Questo lettore ha chiesto di non ricevere più tue email, quindi non gli si può inviare una copia. Rifiutalo invece.`
- **pt** Português: `Este leitor pediu para não receber mais e-mails seus, por isso não lhe pode ser enviado um exemplar. Recuse-o em vez disso.`
- **nl** Nederlands: `Deze lezer wil geen e-mail meer van u, dus er kan geen exemplaar naar hem worden gestuurd. Wijs hem in plaats daarvan af.`
- **pl** Polski: `Ten czytelnik poprosił o brak kolejnych e-maili od autora, więc nie można wysłać mu egzemplarza. Zamiast tego odrzuć zgłoszenie.`
- **ru** Русский: `Этот читатель попросил больше не присылать ему ваши письма, поэтому отправить ему экземпляр нельзя. Вместо этого отклоните его.`
- **tr** Türkçe: `Bu okur sizden artık e-posta almak istemediğini söyledi, bu yüzden ona kopya gönderilemez. Bunun yerine onu reddedin.`
- **ar** العربية: `طلب هذا القارئ ألّا يتلقى منك بريدًا بعد الآن، لذا لا يمكن إرسال نسخة إليه. ارفضه بدلًا من ذلك.`
- **hi** हिन्दी: `इस पाठक ने आपसे और ईमेल न भेजने को कहा है, इसलिए उन्हें प्रति नहीं भेजी जा सकती। इसके बजाय उन्हें मना करें।`
- **mr** मराठी: `या वाचकाने तुमच्याकडून आणखी ईमेल नको असे सांगितले आहे, त्यामुळे त्यांना प्रत पाठवता येत नाही. त्याऐवजी त्यांना नकार द्या.`
- **ja** 日本語: `この読者はあなたからのメールを今後受け取らないよう希望しているため、献本を送れません。代わりにお断りしてください。`
- **zh-Hans** 简体中文: `这位读者已要求不再收到你的邮件，因此无法给其发送书。请改为拒绝。`

### `arcp.suppressedAll`

- **en** (source, Claude's): This reader asked Beuk for no email from any author, so no copy can be sent to them. Decline them instead.
- **es** Español: `Este lector pidió a Beuk no recibir correos de ningún autor, así que no se le puede enviar un ejemplar. Recházalo en su lugar.`
- **fr** Français: `Ce lecteur a demandé à Beuk de ne recevoir aucun e-mail d'aucun auteur : aucun exemplaire ne peut lui être envoyé. Refusez-le plutôt.`
- **de** Deutsch: `Dieser Leser hat Beuk gebeten, ihm von keinem Autor E-Mails zu schicken, daher kann ihm kein Exemplar geschickt werden. Lehnen Sie ihn stattdessen ab.`
- **it** Italiano: `Questo lettore ha chiesto a Beuk di non ricevere email da nessun autore, quindi non gli si può inviare una copia. Rifiutalo invece.`
- **pt** Português: `Este leitor pediu ao Beuk para não receber e-mails de nenhum autor, por isso não lhe pode ser enviado um exemplar. Recuse-o em vez disso.`
- **nl** Nederlands: `Deze lezer heeft Beuk gevraagd hem van geen enkele auteur e-mail te sturen, dus er kan geen exemplaar naar hem worden gestuurd. Wijs hem in plaats daarvan af.`
- **pl** Polski: `Ten czytelnik poprosił Beuk o brak e-maili od jakiegokolwiek autora, więc nie można wysłać mu egzemplarza. Zamiast tego odrzuć zgłoszenie.`
- **ru** Русский: `Этот читатель попросил Beuk не присылать ему письма ни от одного автора, поэтому отправить ему экземпляр нельзя. Вместо этого отклоните его.`
- **tr** Türkçe: `Bu okur Beuk'ten hiçbir yazardan e-posta almamayı istedi, bu yüzden ona kopya gönderilemez. Bunun yerine onu reddedin.`
- **ar** العربية: `طلب هذا القارئ من Beuk ألّا يتلقى بريدًا من أي مؤلف، لذا لا يمكن إرسال نسخة إليه. ارفضه بدلًا من ذلك.`
- **hi** हिन्दी: `इस पाठक ने Beuk से किसी भी लेखक का ईमेल न भेजने को कहा है, इसलिए उन्हें प्रति नहीं भेजी जा सकती। इसके बजाय उन्हें मना करें।`
- **mr** मराठी: `या वाचकाने Beuk ला कोणत्याही लेखकाकडून ईमेल नको असे सांगितले आहे, त्यामुळे त्यांना प्रत पाठवता येत नाही. त्याऐवजी त्यांना नकार द्या.`
- **ja** 日本語: `この読者はどの著者からもメールを受け取らないようBeukに希望しているため、献本を送れません。代わりにお断りしてください。`
- **zh-Hans** 简体中文: `这位读者已要求 Beuk 不再发送任何作者的邮件，因此无法给其发送书。请改为拒绝。`

### `arcp.closeSignups`

- **en** (source, Claude's): Close sign-ups
- **es** Español: `Cerrar inscripciones`
- **fr** Français: `Clore les inscriptions`
- **de** Deutsch: `Anmeldung schließen`
- **it** Italiano: `Chiudi le iscrizioni`
- **pt** Português: `Fechar inscrições`
- **nl** Nederlands: `Aanmelden sluiten`
- **pl** Polski: `Zamknij zapisy`
- **ru** Русский: `Закрыть запись`
- **tr** Türkçe: `Kayıtları kapat`
- **ar** العربية: `أغلق التسجيل`
- **hi** हिन्दी: `साइन अप बंद करें`
- **mr** मराठी: `नोंदणी बंद करा`
- **ja** 日本語: `申し込みを締め切る`
- **zh-Hans** 简体中文: `截止报名`

### `arcp.closeConfirm`

- **en** (source, Claude's): Close sign-ups now? No one new can join or be approved, and this cannot be undone. Copies already given keep working.
- **es** Español: `¿Cerrar las inscripciones ahora? Nadie más podrá apuntarse ni ser aprobado, y no se puede deshacer. Los ejemplares ya entregados siguen funcionando.`
- **fr** Français: `Clore les inscriptions maintenant ? Plus personne ne pourra s'inscrire ni être approuvé, et c'est définitif. Les exemplaires déjà donnés continuent de fonctionner.`
- **de** Deutsch: `Die Anmeldung jetzt schließen? Niemand kann sich dann noch anmelden oder angenommen werden, und das lässt sich nicht rückgängig machen. Bereits vergebene Exemplare funktionieren weiter.`
- **it** Italiano: `Chiudere le iscrizioni adesso? Nessun altro potrà iscriversi o essere approvato, e non si può annullare. Le copie già date continuano a funzionare.`
- **pt** Português: `Fechar as inscrições agora? Mais ninguém se poderá inscrever nem ser aprovado, e não é possível anular. Os exemplares já atribuídos continuam a funcionar.`
- **nl** Nederlands: `Het aanmelden nu sluiten? Niemand kan zich dan nog aanmelden of worden goedgekeurd, en dit kan niet ongedaan worden gemaakt. Exemplaren die al zijn gegeven, blijven werken.`
- **pl** Polski: `Zamknąć zapisy teraz? Nikt nowy nie będzie mógł się zapisać ani zostać zatwierdzony, a tego nie da się cofnąć. Wydane już egzemplarze nadal działają.`
- **ru** Русский: `Закрыть запись сейчас? Никто новый не сможет записаться или получить одобрение, и это нельзя отменить. Уже выданные экземпляры продолжат работать.`
- **tr** Türkçe: `Kayıtlar şimdi kapatılsın mı? Artık kimse kaydolamaz ya da onaylanamaz ve bu geri alınamaz. Verilmiş kopyalar çalışmaya devam eder.`
- **ar** العربية: `أتريد إغلاق التسجيل الآن؟ لن يتمكن أحد جديد من الانضمام أو نيل الموافقة، ولا يمكن التراجع عن ذلك. تبقى النسخ التي أُعطيت تعمل.`
- **hi** हिन्दी: `अभी साइन अप बंद करें? फिर कोई नया पाठक न जुड़ सकेगा, न उसे मंज़ूरी मिल सकेगी, और इसे पलटा नहीं जा सकता। जो प्रतियाँ दी जा चुकी हैं, वे काम करती रहेंगी।`
- **mr** मराठी: `आता नोंदणी बंद करायची? मग कोणीही नवीन वाचक सहभागी होऊ शकणार नाही किंवा त्याला मंजुरी मिळणार नाही, आणि हे उलटवता येत नाही. आधी दिलेल्या प्रती काम करत राहतील.`
- **ja** 日本語: `今すぐ申し込みを締め切りますか？新しい読者の申し込みや承認はできなくなり、取り消せません。すでに渡した献本は引き続き使えます。`
- **zh-Hans** 简体中文: `现在截止报名吗？之后没有新读者能报名或获得批准，而且无法撤销。已经送出的书仍可使用。`

### `arcp.delete`

- **en** (source, Claude's): Delete this ARC
- **es** Español: `Eliminar este ARC`
- **fr** Français: `Supprimer cet ARC`
- **de** Deutsch: `Dieses ARC löschen`
- **it** Italiano: `Elimina questo ARC`
- **pt** Português: `Eliminar este ARC`
- **nl** Nederlands: `Deze ARC verwijderen`
- **pl** Polski: `Usuń ten ARC`
- **ru** Русский: `Удалить этот ARC`
- **tr** Türkçe: `Bu ARC'yi sil`
- **ar** العربية: `احذف حملة ARC هذه`
- **hi** हिन्दी: `यह ARC हटाएँ`
- **mr** मराठी: `हे ARC हटवा`
- **ja** 日本語: `このARCを削除`
- **zh-Hans** 简体中文: `删除这个 ARC`

### `arcp.deleteConfirm`

- **en** (source, fixed by the plan/spec): Delete this ARC? Its readers' links stop working, and their names and email addresses are removed from Beuk. Copies already inside backups stay until those backups are deleted.
- **es** Español: `¿Eliminar este ARC? Los enlaces de sus lectores dejan de funcionar, y sus nombres y direcciones de correo se borran de Beuk. Lo que ya esté en copias de seguridad se queda hasta que esas copias se eliminen.`
- **fr** Français: `Supprimer cet ARC ? Les liens de ses lecteurs cessent de fonctionner, et leurs noms et adresses e-mail sont effacés de Beuk. Ce qui se trouve déjà dans des sauvegardes y reste jusqu'à la suppression de ces sauvegardes.`
- **de** Deutsch: `Dieses ARC löschen? Die Links seiner Leser funktionieren nicht mehr, und ihre Namen und E-Mail-Adressen werden aus Beuk entfernt. Was bereits in Sicherungen liegt, bleibt dort, bis diese Sicherungen gelöscht werden.`
- **it** Italiano: `Eliminare questo ARC? I link dei suoi lettori smettono di funzionare, e i loro nomi e indirizzi email vengono rimossi da Beuk. Ciò che è già nei backup resta lì finché quei backup non vengono eliminati.`
- **pt** Português: `Eliminar este ARC? Os links dos seus leitores deixam de funcionar, e os nomes e endereços de e-mail deles são removidos do Beuk. O que já estiver em cópias de segurança fica lá até essas cópias de segurança serem eliminadas.`
- **nl** Nederlands: `Deze ARC verwijderen? De links van de lezers werken niet meer, en hun namen en e-mailadressen worden uit Beuk verwijderd. Wat al in back-ups staat, blijft daar tot die back-ups worden verwijderd.`
- **pl** Polski: `Usunąć ten ARC? Linki jego czytelników przestaną działać, a ich imiona i adresy e-mail zostaną usunięte z Beuk. To, co jest już w kopiach zapasowych, pozostaje tam do czasu usunięcia tych kopii.`
- **ru** Русский: `Удалить этот ARC? Ссылки его читателей перестанут работать, а их имена и адреса почты будут удалены из Beuk. То, что уже есть в резервных копиях, останется там, пока эти резервные копии не удалят.`
- **tr** Türkçe: `Bu ARC silinsin mi? Okurlarının bağlantıları çalışmayı bırakır, adları ve e-posta adresleri Beuk'ten kaldırılır. Yedeklerde zaten bulunanlar, o yedekler silinene kadar orada kalır.`
- **ar** العربية: `أتريد حذف حملة ARC هذه؟ تتوقف روابط قرّائها عن العمل، وتُزال أسماؤهم وعناوين بريدهم من Beuk. وما هو موجود بالفعل في النسخ الاحتياطية يبقى فيها حتى تُحذف تلك النسخ.`
- **hi** हिन्दी: `यह ARC हटाएँ? इसके पाठकों के लिंक काम करना बंद कर देंगे, और उनके नाम और ईमेल पते Beuk से हटा दिए जाएँगे। जो पहले से बैकअप में है, वह तब तक रहेगा जब तक वे बैकअप हटाए न जाएँ।`
- **mr** मराठी: `हे ARC हटवायचे? त्याच्या वाचकांच्या लिंक काम करणे थांबवतील, आणि त्यांची नावे व ईमेल पत्ते Beuk मधून काढले जातील. जे आधीच बॅकअपमध्ये आहे, ते ते बॅकअप हटवले जाईपर्यंत तिथे राहील.`
- **ja** 日本語: `このARCを削除しますか？読者のリンクは使えなくなり、読者の名前とメールアドレスはBeukから削除されます。すでにバックアップに含まれているものは、そのバックアップが削除されるまで残ります。`
- **zh-Hans** 简体中文: `删除这个 ARC 吗？其读者的链接将失效，他们的姓名和邮箱地址会从 Beuk 中删除。已经在备份中的内容会保留，直到那些备份被删除。`

### `arcp.deleteYes`

- **en** (source, Claude's): Delete
- **es** Español: `Eliminar`
- **fr** Français: `Supprimer`
- **de** Deutsch: `Löschen`
- **it** Italiano: `Elimina`
- **pt** Português: `Eliminar`
- **nl** Nederlands: `Verwijderen`
- **pl** Polski: `Usuń`
- **ru** Русский: `Удалить`
- **tr** Türkçe: `Sil`
- **ar** العربية: `احذف`
- **hi** हिन्दी: `हटाएँ`
- **mr** मराठी: `हटवा`
- **ja** 日本語: `削除`
- **zh-Hans** 简体中文: `删除`

### `arcp.cancel`

- **en** (source, Claude's): Cancel
- **es** Español: `Cancelar`
- **fr** Français: `Annuler`
- **de** Deutsch: `Abbrechen`
- **it** Italiano: `Annulla`
- **pt** Português: `Cancelar`
- **nl** Nederlands: `Annuleren`
- **pl** Polski: `Anuluj`
- **ru** Русский: `Отмена`
- **tr** Türkçe: `İptal`
- **ar** العربية: `إلغاء`
- **hi** हिन्दी: `रद्द करें`
- **mr** मराठी: `रद्द करा`
- **ja** 日本語: `キャンセル`
- **zh-Hans** 简体中文: `取消`

### `arcp.close`

- **en** (source, Claude's): Close
- **es** Español: `Cerrar`
- **fr** Français: `Fermer`
- **de** Deutsch: `Schließen`
- **it** Italiano: `Chiudi`
- **pt** Português: `Fechar`
- **nl** Nederlands: `Sluiten`
- **pl** Polski: `Zamknij`
- **ru** Русский: `Закрыть`
- **tr** Türkçe: `Kapat`
- **ar** العربية: `إغلاق`
- **hi** हिन्दी: `बंद करें`
- **mr** मराठी: `बंद करा`
- **ja** 日本語: `閉じる`
- **zh-Hans** 简体中文: `关闭`

### `arcp.endedSum`

- **en** (source, Claude's; changed by the final fix wave): This ARC ended on {date}. Claimed: {n} of {max}. Copies already given keep working.
- **es** Español: `Este ARC terminó el {date}. Reclamados: {n} de {max}. Los ejemplares ya entregados siguen funcionando.`
- **fr** Français: `Cet ARC s'est terminé le {date}. Réclamés : {n} sur {max}. Les exemplaires déjà donnés continuent de fonctionner.`
- **de** Deutsch: `Dieses ARC endete am {date}. Vergeben: {n} von {max}. Bereits vergebene Exemplare funktionieren weiter.`
- **it** Italiano: `Questo ARC è terminato il {date}. Assegnate: {n} su {max}. Le copie già date continuano a funzionare.`
- **pt** Português: `Este ARC terminou a {date}. Atribuídos: {n} de {max}. Os exemplares já atribuídos continuam a funcionar.`
- **nl** Nederlands: `Deze ARC eindigde op {date}. Geclaimd: {n} van {max}. Exemplaren die al zijn gegeven, blijven werken.`
- **pl** Polski: `Ten ARC zakończył się: {date}. Odebrane: {n} z {max}. Wydane już egzemplarze nadal działają.`
- **ru** Русский: `Этот ARC закончился: {date}. Получено: {n} из {max}. Уже выданные экземпляры продолжат работать.`
- **tr** Türkçe: `Bu ARC sona erdi: {date}. Alınan: {n} / {max}. Verilmiş kopyalar çalışmaya devam eder.`
- **ar** العربية: `انتهت حملة ARC هذه في {date}. النسخ المأخوذة: {n} من {max}. تبقى النسخ التي أُعطيت تعمل.`
- **hi** हिन्दी: `यह ARC {date} को खत्म हुआ। ली गई प्रतियाँ: {max} में से {n}। जो प्रतियाँ दी जा चुकी हैं, वे काम करती रहेंगी।`
- **mr** मराठी: `हे ARC {date} रोजी संपले. घेतलेल्या प्रती: {max} पैकी {n}. आधी दिलेल्या प्रती काम करत राहतील.`
- **ja** 日本語: `このARCは{date}に終了しました。受け取り済み：{n} / {max}。すでに渡した献本は引き続き使えます。`
- **zh-Hans** 简体中文: `这次 ARC 已于 {date} 结束。已领取：{n} / {max}。已经送出的书仍可使用。`

### `arcp.endedWaiting`

- **en** (source, Claude's; changed by the final fix wave): These readers were still waiting when it ended. An ended ARC gives no new copies, so they can only be declined; declining lets them know.
- **es** Español: `Estos lectores seguían esperando cuando terminó. Un ARC terminado no entrega ejemplares nuevos, así que solo se pueden rechazar; al rechazarlos, lo sabrán.`
- **fr** Français: `Ces lecteurs attendaient encore quand il s'est terminé. Un ARC terminé ne donne plus d'exemplaires : ils ne peuvent qu'être refusés, et un refus les prévient.`
- **de** Deutsch: `Diese Leser warteten noch, als es endete. Ein beendetes ARC vergibt keine neuen Exemplare, daher können Sie sie nur ablehnen; so erfahren sie es.`
- **it** Italiano: `Questi lettori erano ancora in attesa quando è terminato. Un ARC terminato non dà nuove copie, quindi puoi solo rifiutarli; così lo sapranno.`
- **pt** Português: `Estes leitores ainda estavam à espera quando terminou. Um ARC terminado não atribui novos exemplares, por isso só os pode recusar; assim ficam a saber.`
- **nl** Nederlands: `Deze lezers wachtten nog toen hij eindigde. Een beëindigde ARC geeft geen nieuwe exemplaren, dus u kunt ze alleen afwijzen; zo weten ze het.`
- **pl** Polski: `Ci czytelnicy wciąż czekali, gdy się zakończył. Zakończony ARC nie wydaje nowych egzemplarzy, więc ich zgłoszenia można tylko odrzucić; wtedy się o tym dowiedzą.`
- **ru** Русский: `Эти читатели ещё ждали, когда он закончился. Закончившийся ARC не выдаёт новых экземпляров, поэтому их можно только отклонить; так они узнают об этом.`
- **tr** Türkçe: `Bu okurlar, ARC sona erdiğinde hâlâ bekliyordu. Sona ermiş bir ARC yeni kopya vermez; bu yüzden onları yalnızca reddedebilirsiniz, böylece haberleri olur.`
- **ar** العربية: `كان هؤلاء القرّاء لا يزالون بالانتظار عندما انتهت. لا تُعطي حملة ARC منتهية نسخًا جديدة، لذا لا يمكنك إلا رفضهم؛ وبالرفض يعلمون بذلك.`
- **hi** हिन्दी: `ये पाठक खत्म होने के समय भी इंतज़ार में थे। खत्म हुआ ARC नई प्रतियाँ नहीं देता, इसलिए उन्हें सिर्फ़ मना किया जा सकता है; मना करने से उन्हें पता चल जाएगा।`
- **mr** मराठी: `हे वाचक ARC संपले तेव्हाही वाट पाहत होते. संपलेले ARC नवीन प्रती देत नाही, त्यामुळे त्यांना फक्त नकार देता येतो; नकार दिल्यावर त्यांना कळेल.`
- **ja** 日本語: `これらの読者は、終了時にまだ承認を待っていました。終了したARCでは新しい献本を渡せないため、お断りすることしかできません。お断りすると、読者に知らせが届きます。`
- **zh-Hans** 简体中文: `结束时这些读者仍在等待。已结束的 ARC 不再送出新书，所以只能拒绝他们；拒绝后他们就会知道结果。`

### `arcp.newH`

- **en** (source, Claude's): Start a new ARC
- **es** Español: `Iniciar un ARC nuevo`
- **fr** Français: `Lancer un nouvel ARC`
- **de** Deutsch: `Ein neues ARC starten`
- **it** Italiano: `Avvia un nuovo ARC`
- **pt** Português: `Iniciar um novo ARC`
- **nl** Nederlands: `Een nieuwe ARC starten`
- **pl** Polski: `Rozpocznij nowy ARC`
- **ru** Русский: `Начать новый ARC`
- **tr** Türkçe: `Yeni bir ARC başlat`
- **ar** العربية: `ابدأ حملة ARC جديدة`
- **hi** हिन्दी: `नया ARC शुरू करें`
- **mr** मराठी: `नवीन ARC सुरू करा`
- **ja** 日本語: `新しいARCを始める`
- **zh-Hans** 简体中文: `开始新的 ARC`

### `arcp.copyNo`

- **en** (source, Claude's — final fix wave): Copy no. {id}
- **es** Español: `Ejemplar n.º {id}`
- **fr** Français: `Exemplaire n° {id}`
- **de** Deutsch: `Exemplar Nr. {id}`
- **it** Italiano: `Copia n. {id}`
- **pt** Português: `Exemplar n.º {id}`
- **nl** Nederlands: `Exemplaar nr. {id}`
- **pl** Polski: `Egzemplarz nr {id}`
- **ru** Русский: `Экземпляр № {id}`
- **tr** Türkçe: `Kopya no. {id}`
- **ar** العربية: `النسخة رقم {id}`
- **hi** हिन्दी: `प्रति संख्या {id}`
- **mr** मराठी: `प्रत क्रमांक {id}`
- **ja** 日本語: `献本番号：{id}`
- **zh-Hans** 简体中文: `预发本编号：{id}`

### `arcp.linkNone`

- **en** (source, Claude's — final fix wave): The signup link can't be shown right now. Make a new signup link to see one; the old link then stops working.
- **es** Español: `Ahora no se puede mostrar el enlace de inscripción. Crea un enlace de inscripción nuevo para ver uno; el anterior deja entonces de funcionar.`
- **fr** Français: `Le lien d'inscription ne peut pas être affiché pour le moment. Créez un nouveau lien d'inscription pour en voir un ; l'ancien cesse alors de fonctionner.`
- **de** Deutsch: `Der Anmelde-Link kann gerade nicht angezeigt werden. Erstellen Sie einen neuen Anmelde-Link, um einen zu sehen; der alte funktioniert dann nicht mehr.`
- **it** Italiano: `Il link di iscrizione non si può mostrare in questo momento. Crea un nuovo link di iscrizione per vederne uno; quello vecchio smette allora di funzionare.`
- **pt** Português: `Neste momento não é possível mostrar o link de inscrição. Crie um novo link de inscrição para ver um; o anterior deixa então de funcionar.`
- **nl** Nederlands: `De aanmeldlink kan nu niet worden getoond. Maak een nieuwe aanmeldlink om er een te zien; de oude werkt dan niet meer.`
- **pl** Polski: `Linku do zapisów nie można teraz pokazać. Utwórz nowy link do zapisów, aby go zobaczyć; stary przestanie wtedy działać.`
- **ru** Русский: `Ссылку для записи сейчас нельзя показать. Создайте новую ссылку для записи, чтобы увидеть её; старая тогда перестанет работать.`
- **tr** Türkçe: `Kayıt bağlantısı şu anda gösterilemiyor. Görmek için yeni bir kayıt bağlantısı oluşturun; eskisi o zaman çalışmaz.`
- **ar** العربية: `لا يمكن عرض رابط التسجيل الآن. أنشئ رابط تسجيل جديدًا لتراه؛ وعندها يتوقف الرابط القديم عن العمل.`
- **hi** हिन्दी: `साइन अप लिंक अभी नहीं दिखाया जा सकता। उसे देखने के लिए नया साइन अप लिंक बनाएँ; तब पुराना लिंक काम करना बंद कर देता है।`
- **mr** मराठी: `नोंदणीची लिंक आत्ता दाखवता येत नाही. ती पाहण्यासाठी नवीन नोंदणीची लिंक तयार करा; मग जुनी लिंक काम करणे थांबते.`
- **ja** 日本語: `いまは申し込みリンクを表示できません。表示するには新しい申し込みリンクを作成してください。古いリンクは使えなくなります。`
- **zh-Hans** 简体中文: `暂时无法显示报名链接。要看到链接，请创建新的报名链接；旧链接随即失效。`

### `arcp.declineConfirm`

- **en** (source, Claude's — final fix wave): Decline {name} ({email})? Beuk emails them that you're not sending a copy this time. A decline can't be undone.
- **es** Español: `¿Rechazar a {name} ({email})? Beuk le avisará por correo de que esta vez no le envías un ejemplar. Un rechazo no se puede deshacer.`
- **fr** Français: `Refuser {name} ({email}) ? Beuk lui écrit que vous ne lui envoyez pas d'exemplaire cette fois-ci. Un refus est définitif.`
- **de** Deutsch: `{name} ({email}) ablehnen? Beuk teilt per E-Mail mit, dass Sie diesmal kein Exemplar schicken. Eine Ablehnung lässt sich nicht rückgängig machen.`
- **it** Italiano: `Rifiutare {name} ({email})? Beuk avvisa per email che questa volta non mandi una copia. Un rifiuto non si può annullare.`
- **pt** Português: `Recusar {name} ({email})? O Beuk envia um e-mail a dizer que desta vez não vai enviar um exemplar. Uma recusa não pode ser anulada.`
- **nl** Nederlands: `{name} ({email}) afwijzen? Beuk mailt dat u deze keer geen exemplaar stuurt. Een afwijzing kan niet ongedaan worden gemaakt.`
- **pl** Polski: `Odrzucić zgłoszenie: {name} ({email})? Beuk wyśle e-mail z informacją, że tym razem egzemplarza nie będzie. Odrzucenia nie da się cofnąć.`
- **ru** Русский: `Отклонить заявку: {name} ({email})? Beuk сообщит по почте, что в этот раз экземпляра не будет. Отказ нельзя отменить.`
- **tr** Türkçe: `{name} ({email}) reddedilsin mi? Beuk, bu sefer kopya göndermediğinizi e-postayla bildirir. Ret geri alınamaz.`
- **ar** العربية: `أتريد رفض {name} ({email})؟ سيُعلِمه Beuk بالبريد أنك لن ترسل نسخة هذه المرة. لا يمكن التراجع عن الرفض.`
- **hi** हिन्दी: `{name} ({email}) को मना करें? Beuk उन्हें ईमेल से बताएगा कि इस बार उन्हें प्रति नहीं भेजी जाएगी। मना करने को पलटा नहीं जा सकता।`
- **mr** मराठी: `{name} ({email}) यांना नकार द्यायचा? या वेळी त्यांना प्रत पाठवली जाणार नाही, हे Beuk त्यांना ईमेलने कळवेल. नकार उलटवता येत नाही.`
- **ja** 日本語: `{name}（{email}）さんをお断りしますか？今回は献本を送らないことを、Beukがメールでお知らせします。お断りは取り消せません。`
- **zh-Hans** 简体中文: `要拒绝 {name}（{email}）吗？Beuk 会发邮件告诉对方，这次不会给他们送书。拒绝后无法撤销。`

### `arcp.newLinkConfirm`

- **en** (source, Claude's — final fix wave): Make a new signup link? The current link stops working at once, so anyone you already sent it to will need the new one.
- **es** Español: `¿Crear un enlace de inscripción nuevo? El actual deja de funcionar enseguida, así que a quien ya se lo enviaste le hará falta el nuevo.`
- **fr** Français: `Créer un nouveau lien d'inscription ? Le lien actuel cesse aussitôt de fonctionner : les personnes à qui vous l'avez déjà envoyé auront besoin du nouveau.`
- **de** Deutsch: `Einen neuen Anmelde-Link erstellen? Der jetzige Link funktioniert sofort nicht mehr; wem Sie ihn schon geschickt haben, braucht dann den neuen.`
- **it** Italiano: `Creare un nuovo link di iscrizione? Quello attuale smette subito di funzionare, quindi a chi l'hai già mandato servirà quello nuovo.`
- **pt** Português: `Criar um novo link de inscrição? O atual deixa de funcionar de imediato, por isso quem já o recebeu vai precisar do novo.`
- **nl** Nederlands: `Een nieuwe aanmeldlink maken? De huidige link werkt meteen niet meer, dus wie hem al van u kreeg, heeft de nieuwe nodig.`
- **pl** Polski: `Utworzyć nowy link do zapisów? Obecny link od razu przestanie działać, więc osoby, które już go dostały, będą potrzebować nowego.`
- **ru** Русский: `Создать новую ссылку для записи? Текущая ссылка сразу перестанет работать, и тем, кому вы её уже отправили, понадобится новая.`
- **tr** Türkçe: `Yeni bir kayıt bağlantısı oluşturulsun mu? Şimdiki bağlantı hemen çalışmayı bırakır; onu gönderdiğiniz kişilerin yenisine ihtiyacı olur.`
- **ar** العربية: `أتريد إنشاء رابط تسجيل جديد؟ يتوقف الرابط الحالي عن العمل فورًا، فمن أرسلته إليهم سيحتاجون إلى الرابط الجديد.`
- **hi** हिन्दी: `नया साइन अप लिंक बनाएँ? मौजूदा लिंक तुरंत काम करना बंद कर देगा, इसलिए जिन्हें आपने यह भेजा है, उन्हें नए लिंक की ज़रूरत पड़ेगी।`
- **mr** मराठी: `नवीन नोंदणीची लिंक तयार करायची? सध्याची लिंक लगेच काम करणे थांबवेल; ज्यांना तुम्ही ती आधीच पाठवली आहे, त्यांना नवीन लिंक पाठवा.`
- **ja** 日本語: `新しい申し込みリンクを作成しますか？いまのリンクはすぐに使えなくなるため、すでに送った相手には新しいリンクが必要になります。`
- **zh-Hans** 简体中文: `要创建新的报名链接吗？当前链接会立即失效，已经收到它的人需要新的链接。`

### `arcp.holdersN`

- **en** (source, Claude's — final fix wave): Readers holding a copy: {n}
- **es** Español: `Lectores con ejemplar: {n}`
- **fr** Français: `Lecteurs qui ont un exemplaire : {n}`
- **de** Deutsch: `Leser mit Exemplar: {n}`
- **it** Italiano: `Lettori con una copia: {n}`
- **pt** Português: `Leitores com exemplar: {n}`
- **nl** Nederlands: `Lezers met een exemplaar: {n}`
- **pl** Polski: `Czytelnicy z egzemplarzem: {n}`
- **ru** Русский: `Читателей с экземпляром: {n}`
- **tr** Türkçe: `Kopyası olan okurlar: {n}`
- **ar** العربية: `القرّاء الذين لديهم نسخة: {n}`
- **hi** हिन्दी: `जिन पाठकों के पास प्रति है: {n}`
- **mr** मराठी: `प्रत असलेले वाचक: {n}`
- **ja** 日本語: `献本を持っている読者：{n}`
- **zh-Hans** 简体中文: `持有预发本的读者：{n}`

### `arcp.mailWhy.from`

- **en** (source, Claude's — final fix wave): the sender address, ARC_MAIL_FROM, is not set
- **es** Español: `la dirección del remitente, ARC_MAIL_FROM, no está configurada`
- **fr** Français: `l'adresse d'expéditeur, ARC_MAIL_FROM, n'est pas définie`
- **de** Deutsch: `die Absenderadresse ARC_MAIL_FROM ist nicht gesetzt`
- **it** Italiano: `l'indirizzo del mittente, ARC_MAIL_FROM, non è impostato`
- **pt** Português: `o endereço do remetente, ARC_MAIL_FROM, não está definido`
- **nl** Nederlands: `het afzenderadres, ARC_MAIL_FROM, is niet ingesteld`
- **pl** Polski: `adres nadawcy, ARC_MAIL_FROM, nie jest ustawiony`
- **ru** Русский: `адрес отправителя, ARC_MAIL_FROM, не задан`
- **tr** Türkçe: `gönderen adresi, ARC_MAIL_FROM, ayarlanmamış`
- **ar** العربية: `عنوان المرسِل ARC_MAIL_FROM غير مضبوط`
- **hi** हिन्दी: `भेजने वाले का पता, ARC_MAIL_FROM, सेट नहीं है`
- **mr** मराठी: `पाठवणाऱ्याचा पत्ता, ARC_MAIL_FROM, सेट केलेला नाही`
- **ja** 日本語: `送信元アドレス（ARC_MAIL_FROM）が設定されていません`
- **zh-Hans** 简体中文: `未设置发件人地址 ARC_MAIL_FROM`

### `arcp.mailWhy.smtp`

- **en** (source, Claude's — final fix wave): the mail server, ARC_SMTP_URL, is not set
- **es** Español: `el servidor de correo, ARC_SMTP_URL, no está configurado`
- **fr** Français: `le serveur de messagerie, ARC_SMTP_URL, n'est pas défini`
- **de** Deutsch: `der Mailserver ARC_SMTP_URL ist nicht gesetzt`
- **it** Italiano: `il server di posta, ARC_SMTP_URL, non è impostato`
- **pt** Português: `o servidor de e-mail, ARC_SMTP_URL, não está definido`
- **nl** Nederlands: `de mailserver, ARC_SMTP_URL, is niet ingesteld`
- **pl** Polski: `serwer poczty, ARC_SMTP_URL, nie jest ustawiony`
- **ru** Русский: `почтовый сервер, ARC_SMTP_URL, не задан`
- **tr** Türkçe: `e-posta sunucusu, ARC_SMTP_URL, ayarlanmamış`
- **ar** العربية: `خادم البريد ARC_SMTP_URL غير مضبوط`
- **hi** हिन्दी: `मेल सर्वर, ARC_SMTP_URL, सेट नहीं है`
- **mr** मराठी: `मेल सर्व्हर, ARC_SMTP_URL, सेट केलेला नाही`
- **ja** 日本語: `メールサーバー（ARC_SMTP_URL）が設定されていません`
- **zh-Hans** 简体中文: `未设置邮件服务器 ARC_SMTP_URL`

### `arcp.mailWhy.salt`

- **en** (source, Claude's — final fix wave): ARC_SUPPRESSION_SALT is not set
- **es** Español: `ARC_SUPPRESSION_SALT no está configurado`
- **fr** Français: `ARC_SUPPRESSION_SALT n'est pas défini`
- **de** Deutsch: `ARC_SUPPRESSION_SALT ist nicht gesetzt`
- **it** Italiano: `ARC_SUPPRESSION_SALT non è impostato`
- **pt** Português: `ARC_SUPPRESSION_SALT não está definido`
- **nl** Nederlands: `ARC_SUPPRESSION_SALT is niet ingesteld`
- **pl** Polski: `ARC_SUPPRESSION_SALT nie jest ustawiony`
- **ru** Русский: `ARC_SUPPRESSION_SALT не задан`
- **tr** Türkçe: `ARC_SUPPRESSION_SALT ayarlanmamış`
- **ar** العربية: `ARC_SUPPRESSION_SALT غير مضبوط`
- **hi** हिन्दी: `ARC_SUPPRESSION_SALT सेट नहीं है`
- **mr** मराठी: `ARC_SUPPRESSION_SALT सेट केलेला नाही`
- **ja** 日本語: `ARC_SUPPRESSION_SALT が設定されていません`
- **zh-Hans** 简体中文: `未设置 ARC_SUPPRESSION_SALT`

### `arcp.mailWhy.saltShort`

- **en** (source, Claude's — final fix wave): ARC_SUPPRESSION_SALT is shorter than 32 characters
- **es** Español: `ARC_SUPPRESSION_SALT tiene menos de 32 caracteres`
- **fr** Français: `ARC_SUPPRESSION_SALT fait moins de 32 caractères`
- **de** Deutsch: `ARC_SUPPRESSION_SALT ist kürzer als 32 Zeichen`
- **it** Italiano: `ARC_SUPPRESSION_SALT è più corto di 32 caratteri`
- **pt** Português: `ARC_SUPPRESSION_SALT tem menos de 32 caracteres`
- **nl** Nederlands: `ARC_SUPPRESSION_SALT is korter dan 32 tekens`
- **pl** Polski: `ARC_SUPPRESSION_SALT ma mniej niż 32 znaki`
- **ru** Русский: `ARC_SUPPRESSION_SALT короче 32 символов`
- **tr** Türkçe: `ARC_SUPPRESSION_SALT 32 karakterden kısa`
- **ar** العربية: `ARC_SUPPRESSION_SALT أقصر من 32 حرفًا`
- **hi** हिन्दी: `ARC_SUPPRESSION_SALT 32 अक्षरों से छोटा है`
- **mr** मराठी: `ARC_SUPPRESSION_SALT 32 अक्षरांपेक्षा लहान आहे`
- **ja** 日本語: `ARC_SUPPRESSION_SALT が32文字より短くなっています`
- **zh-Hans** 简体中文: `ARC_SUPPRESSION_SALT 少于 32 个字符`

### `arcp.sendWhy.off`

- **en** (source, Claude's — final fix wave): ARC email is not set up on this server
- **es** Español: `el correo de los ARC no está configurado en este servidor`
- **fr** Français: `l'e-mail des ARC n'est pas configuré sur ce serveur`
- **de** Deutsch: `die ARC-E-Mail ist auf diesem Server nicht eingerichtet`
- **it** Italiano: `l'email degli ARC non è configurata su questo server`
- **pt** Português: `o e-mail dos ARC não está configurado neste servidor`
- **nl** Nederlands: `ARC-e-mail is op deze server niet ingesteld`
- **pl** Polski: `poczta ARC nie jest skonfigurowana na tym serwerze`
- **ru** Русский: `почта для ARC на этом сервере не настроена`
- **tr** Türkçe: `bu sunucuda ARC e-postası ayarlanmamış`
- **ar** العربية: `بريد ARC غير مُعدّ على هذا الخادم`
- **hi** हिन्दी: `इस सर्वर पर ARC ईमेल सेट नहीं है`
- **mr** मराठी: `या सर्व्हरवर ARC ईमेल सेट केलेले नाही`
- **ja** 日本語: `このサーバーではARC用のメールが設定されていません`
- **zh-Hans** 简体中文: `此服务器未设置 ARC 邮件`

### `arcp.sendWhy.optedOut`

- **en** (source, Claude's — final fix wave): this reader asked for no more email
- **es** Español: `este lector pidió no recibir más correos`
- **fr** Français: `ce lecteur a demandé à ne plus recevoir d'e-mails`
- **de** Deutsch: `dieser Leser möchte keine E-Mails mehr`
- **it** Italiano: `questo lettore ha chiesto di non ricevere più email`
- **pt** Português: `este leitor pediu para não receber mais e-mails`
- **nl** Nederlands: `deze lezer wil geen e-mail meer ontvangen`
- **pl** Polski: `ten czytelnik nie chce już dostawać e-maili`
- **ru** Русский: `этот читатель отказался от писем`
- **tr** Türkçe: `bu okur artık e-posta almak istemiyor`
- **ar** العربية: `طلب هذا القارئ ألا يتلقى بريدًا بعد الآن`
- **hi** हिन्दी: `इस पाठक ने आगे ईमेल न भेजने को कहा है`
- **mr** मराठी: `या वाचकाने आणखी ईमेल न पाठवण्यास सांगितले आहे`
- **ja** 日本語: `この読者はメールの停止を希望しています`
- **zh-Hans** 简体中文: `这位读者已要求不再接收邮件`

### `arcp.sendWhy.limit`

- **en** (source, Claude's — final fix wave): ARC email is over a sending limit right now
- **es** Español: `el correo de los ARC ha superado ahora un límite de envíos`
- **fr** Français: `l'e-mail des ARC dépasse en ce moment une limite d'envoi`
- **de** Deutsch: `die ARC-E-Mail liegt gerade über einem Sendelimit`
- **it** Italiano: `l'email degli ARC ha superato al momento un limite di invio`
- **pt** Português: `o e-mail dos ARC está neste momento acima de um limite de envio`
- **nl** Nederlands: `ARC-e-mail zit nu boven een verzendlimiet`
- **pl** Polski: `poczta ARC przekroczyła teraz limit wysyłki`
- **ru** Русский: `почта для ARC сейчас превысила лимит отправки`
- **tr** Türkçe: `ARC e-postası şu anda bir gönderim sınırını aştı`
- **ar** العربية: `تجاوز بريد ARC الآن أحد حدود الإرسال`
- **hi** हिन्दी: `ARC ईमेल अभी भेजने की एक सीमा पार कर चुका है`
- **mr** मराठी: `ARC ईमेलने आत्ता पाठवण्याची एक मर्यादा ओलांडली आहे`
- **ja** 日本語: `ARC用のメールが現在、送信の上限を超えています`
- **zh-Hans** 简体中文: `ARC 邮件目前已超出发送上限`

### `arcp.sendWhy.refused`

- **en** (source, Claude's — final fix wave): the mail server did not accept it
- **es** Español: `el servidor de correo no lo aceptó`
- **fr** Français: `le serveur de messagerie ne l'a pas accepté`
- **de** Deutsch: `der Mailserver hat sie nicht angenommen`
- **it** Italiano: `il server di posta non l'ha accettata`
- **pt** Português: `o servidor de e-mail não o aceitou`
- **nl** Nederlands: `de mailserver heeft hem niet aangenomen`
- **pl** Polski: `serwer poczty go nie przyjął`
- **ru** Русский: `почтовый сервер его не принял`
- **tr** Türkçe: `e-posta sunucusu kabul etmedi`
- **ar** العربية: `لم يقبله خادم البريد`
- **hi** हिन्दी: `मेल सर्वर ने उसे स्वीकार नहीं किया`
- **mr** मराठी: `मेल सर्व्हरने तो स्वीकारला नाही`
- **ja** 日本語: `メールサーバーが受け付けませんでした`
- **zh-Hans** 简体中文: `邮件服务器没有接受它`

### `arcp.pastH`

- **en** (source, Claude's — final fix wave): Earlier ARCs for this book
- **es** Español: `ARC anteriores de este libro`
- **fr** Français: `ARC précédents pour ce livre`
- **de** Deutsch: `Frühere ARCs für dieses Buch`
- **it** Italiano: `ARC precedenti per questo libro`
- **pt** Português: `ARC anteriores deste livro`
- **nl** Nederlands: `Eerdere ARC's voor dit boek`
- **pl** Polski: `Wcześniejsze ARC tej książki`
- **ru** Русский: `Прежние ARC этой книги`
- **tr** Türkçe: `Bu kitabın önceki ARC'leri`
- **ar** العربية: `حملات ARC السابقة لهذا الكتاب`
- **hi** हिन्दी: `इस किताब के पिछले ARC`
- **mr** मराठी: `या पुस्तकाचे आधीचे ARC`
- **ja** 日本語: `この本の過去のARC`
- **zh-Hans** 简体中文: `这本书以前的 ARC`

### `arcp.datesBad`

- **en** (source, Claude's — final fix wave): Choose dates from today on, with sign-ups closing within 400 days.
- **es** Español: `Elige fechas a partir de hoy, con el cierre de inscripciones dentro de 400 días.`
- **fr** Français: `Choisissez des dates à partir d'aujourd'hui, avec une fin des inscriptions dans les 400 jours.`
- **de** Deutsch: `Wählen Sie Daten ab heute, mit einem Anmeldeschluss innerhalb von 400 Tagen.`
- **it** Italiano: `Scegli date da oggi in poi, con la chiusura delle iscrizioni entro 400 giorni.`
- **pt** Português: `Escolha datas a partir de hoje, com o fecho das inscrições dentro de 400 dias.`
- **nl** Nederlands: `Kies datums vanaf vandaag, met een aanmeldsluiting binnen 400 dagen.`
- **pl** Polski: `Wybierz daty od dziś, z zamknięciem zapisów w ciągu 400 dni.`
- **ru** Русский: `Выберите даты не раньше сегодняшнего дня, чтобы запись закрывалась не позже чем через 400 дней.`
- **tr** Türkçe: `Bugünden itibaren tarihler seçin; kayıtların kapanış tarihi en fazla 400 gün sonrası olabilir.`
- **ar** العربية: `اختر تواريخ تبدأ من اليوم، على أن يُغلق التسجيل خلال 400 يوم.`
- **hi** हिन्दी: `आज या उसके बाद की तारीखें चुनें, और साइन अप 400 दिनों के भीतर बंद हों।`
- **mr** मराठी: `आजपासून पुढच्या तारखा निवडा; नोंदणी बंद होण्याची तारीख 400 दिवसांच्या आत असावी.`
- **ja** 日本語: `今日以降の日付を選んでください。申し込みの締め切りは400日以内にしてください。`
- **zh-Hans** 简体中文: `请选择今天或以后的日期，报名截止日期须在 400 天之内。`

## 9. ARC reader pages and reader emails (90 keys, 2026-11-27; 4 of them added by the final fix wave; 4 more on 2026-11-28 for the house style — the code counts 93 draft keys now)

What a reader of an ARC campaign sees (slice 1, `src/arc/strings.ts`): the claim page, the code page, the waiting page,
the copy page, the Not me / Stop pages, the calm error pages and their footer, and every reader email (the code, the
copy, waiting, approved, declined, and the footer each one carries). The page and the email take the book's language
(`arcLang(snapshot.language)`); a book language with no interface pack reads in English. The tables are in
`src/arc/strings.ts` (`ES` … `ZH`), in English key order.

**English.** Fixed word for word by the plan and the spec: `arc.mail.review`, `arc.mail.stampNote`, `arc.claim.title`,
`.lede`, `.review` (ruling F15), `.submit`, `.stampNote`, `.profile`, `arc.copy.title`, `.for`, `.download`, `.read`,
`.keep`, `arc.theAuthor`; V's: `arc.notMe.body` and `arc.stop.body`. Every other English string is Claude's (Tasks 2, 6
and 7) and is V's to confirm in the PR. **All 14 other languages below are drafts written by Claude by hand:
not approved, not read by a native speaker.** No translation service or API was called.

**Final fix wave (2026-11-27), new or changed drafts in this section:** `arc.mail.code.link` (the code page's link in
the code email, ruling C6), `arc.mail.code.for` (the name the code confirms, final review Important 1),
`arc.stop.doneCopy` (new), and `arc.stop.done` (changed: its second sentence, "Your copy keeps working.", is now `arc.stop.doneCopy`, shown only to a
reader whose copy still opens, ruling C7; each draft was split at the same sentence). All are Claude's English and
Claude's drafts, unsigned like the rest.

**House style (2026-11-28), new drafts in this section:** the reader emails were redrawn in the founding-reader
invitation's look (V: the code email had "3 urls … just pasted all over"). The HTML now shows no URL: the code page and
the copy are one button each, and Not me / Stop are linked words. Four new keys, all Claude's English and Claude's
drafts, unsigned like the rest: `arc.mail.kicker` (the small line above the book's title), `arc.mail.by` (the line under
it, left out when the book names no author), `arc.mail.copy.button` (ready and approved) and `arc.mail.code.button`
(the code email; each draft repeats that language's `arc.code.title`, the title of the page the button opens). The
kicker reuses each language's book-copy word below. **`arc.mail.by`**: **pl** is `{author}` alone (a Polish byline
names the author bare; *Autor:* would mark a gender), **ru** *Автор: {author}* as `arc.mail.ready.lead` already writes
it, **tr** *Yazan: {author}* (no suffix), **de** *von {author}* (the dative rule), **ar** *بقلم*, **hi** *{author} द्वारा
लिखित*, **mr** *लेखन: {author}* (no gender either way), **ja** and **zh-Hans** *{author} 著*. No new key for the footer's
link words: they are `arc.notMe.title` and `arc.stop.title`, the titles of the pages they open. The code panel's
label is `arc.code.label` (the code page's field label). The plain-text part is unchanged and keeps every URL.

**Not translated, on purpose (6 keys, English in every language):**

- `arc.stamp` and `arc.stampPage.title`: the stamp line inside readers' EPUBs and the title of the page it adds (ruling
  F16: an unsigned translation inside a reader's EPUB cannot be recalled from a device). `arcp.stamp` (§8) is the
  panel's line, not this one.
- `arc.mail.goneTitle` and `arc.mail.gone`: the page for a used or unknown mail link knows no reader language (a used
  Not me link names nobody any more), so it is English (`renderMailGonePage`).
- `arc.page.badFormTitle` and `arc.page.badForm` (final fix wave, ruling C7): the page for a form body the server
  refuses to read (too long, too many fields). The body is refused before the route reads its link, so no book and no
  reader language is known (`renderBadFormPage`).

How the drafts were made (`tests/arc-strings.test.ts` checks every mechanical rule):

- Every English key less the four above, none empty, none still the English (except `arc.foot.privacy` in **it** and
  **nl**, "Privacy", as the studio's own `legal.privacy`); `{placeholders}` byte for byte, the same set and count.
  English has no `…Plural` keys, so no draft needs a plural twin.
- Amazon rule (plan Global Constraints): no draft says "in exchange for a review" or treats a review as owed. The test
  holds one pattern per language (that language's "in exchange / in return", "owe" and "must / have to", with
  Unicode word edges; ja, zh-Hans and ar as substrings) and requires each review line to carry its "if you'd like"
  (es *Si quieres*, fr *Si vous souhaitez*, de *Wenn Sie*, it *Se … vuoi*, pt *Se quiser*, nl *Als u*, pl *Jeśli*, ru
  *Если*, tr *isterseniz*, ar *إن رغبت*, hi *अगर आप*, mr *…असेल, तर*, ja *…思ったら*, zh-Hans *如果你*). The patterns are
  Claude's, not a translator's.
- Address form as each studio pack: *tú* (es, it), *vous* (fr), *Sie* (de), the third person (pt, European as the
  pack), *u* (nl), *Ty* (pl, as the pack's *Twój*), *вы* (ru), *siz* (tr), the second person (ar), *आप* (hi), *तुम्ही*
  (mr, no nukta), polite form with no pronoun (ja), *你* (zh-Hans). Footer words are the studio's `legal.privacy` /
  `legal.terms` in each language.
- Book copy words as the §8 panel: es *ejemplar anticipado*, fr *exemplaire en avant-première*, de *Vorab-Exemplar*, it
  *copia in anteprima*, pt *exemplar antecipado*, nl *voorpublicatie-exemplaar*, pl *egzemplarz przedpremierowy*, ru
  *сигнальный экземпляр*, tr *ön okuma kopyası*, ar *نسخة مسبقة*, hi *रिलीज़ से पहले की प्रति*, mr *प्रकाशनापूर्वीची प्रत*,
  ja *献本*, zh-Hans *预发本*.

Points worth a look:

- **`{author}` is a name, or `arc.theAuthor` when the book names none**, so each draft keeps it where any name reads
  and the fallback is chosen to fit every sentence it lands in:
  **de** always in the dative (after *von* / *bei*; the test checks it), fallback *dem Autor*; **es** *su autor*;
  **it** *chi l'ha scritto* and **pt** *quem o escreveu* (no preposition contracts with them, as *dell'autore* / *do
  autor* would need); **fr** *l'auteur*, and *par {author}* where French allows it, since *de* does not elide before a
  vowel-initial name; **pl** and **ru** keep `{author}` in the nominative and never give it a past-tense verb (those
  agree with a gender): labels such as *Nadawca: {author}*, *{author}: ваша заявка одобрена*, *(автор: {author})*, and
  present or future verbs (pl *{author} zgadza się na Twoją prośbę* for "approved"); **ar**, **hi** and **mr** use
  passive or ergative forms so no verb carries the author's gender (hi *{author} की ओर से … दी जा रही हैं*, mr
  *{author} यांनी … मंजूर केली*, ar *تمت موافقة {author}*); **tr** puts no suffix on any placeholder (*{author}
  tarafından*, *{title} için*; the test checks it). As in English, a sentence that starts with the fallback starts in
  lower case (*the author looks at each request* → es *su autor revisa…*).
- **pl** and **ru** past tenses of the *reader* are gendered too, so buttons say "This is not my request" (*To nie moja
  prośba*, *Это не моя заявка*) for "I didn't ask for a copy", and pl uses impersonal forms (*złożono prośbę*).
- **Titles** are quoted where the grammar needs it (a title cannot decline): pl „{title}”, ru «{title}» (with *книги*),
  ja 『{title}』, zh-Hans 《{title}》. Other languages leave `{title}` bare, as English does.
- **`{minutes}`** (30 today): pl and ru write *{minutes} min.* / *{minutes} мин.*, which reads with any number; **ar**
  *{minutes} دقيقة* is right for 11–99 (it would need *دقائق* for 3–10); every other draft reads for any n ≠ 1.
- **Marathi date**: `launchDateText` now formats Marathi with Western digits (*14 फेब्रुवारी, 2027*), as the Marathi
  pack writes every number; Intl's `mr` default is Devanagari digits. Other languages are unchanged.
- **The reader emails go to third parties, so each draft says no more than English**: Not me deletes the name and
  email from this book, closes this copy, and stops mail from any author on Beuk; the backups line says they can
  remain in older backups and that the block is kept in backups too; Stop covers only that author's books and the
  copy keeps working (said only to a reader whose copy still opens, `arc.stop.doneCopy`: ruling C7, final fix wave; the
  14 drafts of `arc.stop.done` were split with the English in the same commit). `arc.stop.body` is V's verbatim line
  and still says "Your copy keeps working." on the button page, for every reader: V's to change, not changed here.
- **`arc.mail.code.for`** keeps `{name}` where any name reads: **pl** *dla osoby: {name}* and **ru** *выдан на имя:
  {name}* keep it in the nominative; **ja** adds さん; **tr** puts no suffix on it (*şu kişi için: {name}*).
- **ja** adds さん after the reader's own name (`arc.wait.lead`, `arc.copy.for`); `arc.mail.notMe` reads "if you have
  no idea about this" (心当たりがない場合), the usual Japanese for "Not you?".
- **zh-Hans** avoids 必须 ("must") everywhere, so the review line ends 这从来都不是硬性要求 ("it is never a requirement").
- **hi** `arc.mail.notMe` / `arc.notMe.title` ask "You didn't ask for it?" (आपने नहीं माँगी थी?), since "it wasn't you"
  (आप नहीं थे / थीं) would need the reader's gender.

### `arc.mail.review`

- **en** (source, fixed by the plan/spec): If you'd like to review it after reading, you're welcome to. It's never required.
- **es** Español: `Si quieres reseñarlo después de leerlo, puedes hacerlo. Nunca es obligatorio.`
- **fr** Français: `Si vous souhaitez donner votre avis sur ce livre après l'avoir lu, libre à vous. Ce n'est jamais obligatoire.`
- **de** Deutsch: `Wenn Sie es nach dem Lesen rezensieren möchten, sind Sie herzlich dazu eingeladen. Pflicht ist das nie.`
- **it** Italiano: `Se dopo averlo letto vuoi recensirlo, fallo pure. Non è mai obbligatorio.`
- **pt** Português: `Se quiser fazer uma crítica depois de o ler, esteja à vontade. Nunca é obrigatório.`
- **nl** Nederlands: `Als u het na het lezen wilt recenseren, mag dat graag. Het is nooit verplicht.`
- **pl** Polski: `Jeśli po lekturze zechcesz napisać recenzję, śmiało. Nigdy nie jest to obowiązkowe.`
- **ru** Русский: `Если после прочтения захотите написать отзыв — пожалуйста. Это никогда не обязательно.`
- **tr** Türkçe: `Okuduktan sonra yorum yazmak isterseniz yazabilirsiniz. Bu hiçbir zaman zorunlu değildir.`
- **ar** العربية: `إن رغبت في مراجعته بعد قراءته، فأهلًا بذلك. وليس ذلك مطلوبًا أبدًا.`
- **hi** हिन्दी: `अगर आप पढ़ने के बाद इसका रिव्यू लिखना चाहें, तो आपका स्वागत है। यह कभी ज़रूरी नहीं है।`
- **mr** मराठी: `वाचून झाल्यावर तुम्हाला परीक्षण लिहायचे असेल, तर तुमचे स्वागत आहे. ते कधीही आवश्यक नाही.`
- **ja** 日本語: `読み終えたあとでレビューを書きたいと思ったら、どうぞご自由に。書く必要はまったくありません。`
- **zh-Hans** 简体中文: `如果你读完后想写书评，非常欢迎。这从来都不是硬性要求。`

### `arc.mail.stampNote`

- **en** (source, fixed by the plan/spec): Your copy shows your name and email on its copyright page.
- **es** Español: `Tu ejemplar muestra tu nombre y tu correo en la página de derechos de autor.`
- **fr** Français: `Votre exemplaire porte votre nom et votre adresse e-mail sur sa page de copyright.`
- **de** Deutsch: `Ihr Exemplar zeigt Ihren Namen und Ihre E-Mail-Adresse auf der Copyright-Seite.`
- **it** Italiano: `La tua copia mostra il tuo nome e la tua email nella pagina del copyright.`
- **pt** Português: `O seu exemplar mostra o seu nome e o seu e-mail na página de direitos de autor.`
- **nl** Nederlands: `Uw exemplaar toont uw naam en e-mailadres op de copyrightpagina.`
- **pl** Polski: `Twój egzemplarz pokazuje Twoje imię i adres e-mail na stronie z prawami autorskimi.`
- **ru** Русский: `В вашем экземпляре на странице с авторскими правами указаны ваше имя и адрес почты.`
- **tr** Türkçe: `Kopyanızın telif hakkı sayfasında adınız ve e-posta adresiniz yer alır.`
- **ar** العربية: `تُظهر نسختك اسمك وبريدك الإلكتروني في صفحة حقوق النشر.`
- **hi** हिन्दी: `आपकी प्रति के कॉपीराइट पेज पर आपका नाम और ईमेल दिखता है।`
- **mr** मराठी: `तुमच्या प्रतीच्या कॉपीराइट पानावर तुमचे नाव आणि ईमेल दिसते.`
- **ja** 日本語: `献本の著作権ページには、お名前とメールアドレスが入っています。`
- **zh-Hans** 简体中文: `你的这一份在版权页上印有你的姓名和邮箱。`

### `arc.mail.why`

- **en** (source, Claude's): You got this email because someone asked for an advance copy of {title} with this address.
- **es** Español: `Recibes este correo porque alguien pidió un ejemplar anticipado de {title} con esta dirección.`
- **fr** Français: `Vous recevez cet e-mail parce que quelqu'un a demandé un exemplaire en avant-première de {title} avec cette adresse.`
- **de** Deutsch: `Sie erhalten diese E-Mail, weil jemand mit dieser Adresse ein Vorab-Exemplar von {title} angefragt hat.`
- **it** Italiano: `Ricevi questa email perché qualcuno ha chiesto una copia in anteprima di {title} con questo indirizzo.`
- **pt** Português: `Recebeu este e-mail porque alguém pediu um exemplar antecipado de {title} com este endereço.`
- **nl** Nederlands: `U krijgt deze e-mail omdat iemand met dit adres een voorpublicatie-exemplaar van {title} heeft aangevraagd.`
- **pl** Polski: `Dostajesz ten e-mail, bo ktoś poprosił z tego adresu o egzemplarz przedpremierowy „{title}”.`
- **ru** Русский: `Вы получили это письмо, потому что кто-то запросил сигнальный экземпляр книги «{title}» на этот адрес.`
- **tr** Türkçe: `Bu e-postayı, biri bu adresle {title} için ön okuma kopyası istediği için aldınız.`
- **ar** العربية: `وصلتك هذه الرسالة لأن أحدهم طلب نسخة مسبقة من {title} بهذا العنوان.`
- **hi** हिन्दी: `आपको यह ईमेल इसलिए मिला, क्योंकि किसी ने इस पते से {title} की रिलीज़ से पहले की प्रति माँगी थी।`
- **mr** मराठी: `कोणीतरी या पत्त्यावरून {title} ची प्रकाशनापूर्वीची प्रत मागितली, म्हणून तुम्हाला हा ईमेल आला आहे.`
- **ja** 日本語: `このメールは、どなたかがこのアドレスで『{title}』の献本を申し込んだため、お送りしています。`
- **zh-Hans** 简体中文: `你收到这封邮件，是因为有人用这个地址申请了《{title}》的预发本。`

### `arc.mail.who`

- **en** (source, Claude's): Sent by {author}, through Beuk.
- **es** Español: `Enviado por {author}, a través de Beuk.`
- **fr** Français: `Envoyé par {author}, via Beuk.`
- **de** Deutsch: `Gesendet von {author}, über Beuk.`
- **it** Italiano: `Inviata da {author}, tramite Beuk.`
- **pt** Português: `Enviado por {author}, através do Beuk.`
- **nl** Nederlands: `Verzonden door {author}, via Beuk.`
- **pl** Polski: `Nadawca: {author}, przez Beuk.`
- **ru** Русский: `Отправитель: {author}, через Beuk.`
- **tr** Türkçe: `Gönderen: {author}, Beuk aracılığıyla.`
- **ar** العربية: `المُرسِل: {author}، عبر Beuk.`
- **hi** हिन्दी: `{author} की ओर से, Beuk के ज़रिए भेजा गया।`
- **mr** मराठी: `{author} यांच्याकडून, Beuk मार्फत पाठवलेला.`
- **ja** 日本語: `送信者：{author}（Beuk経由）`
- **zh-Hans** 简体中文: `发件人：{author}，经由 Beuk 发送。`

### `arc.mail.notMe`

- **en** (source, Claude's): Not you? {url}
- **es** Español: `¿No eres tú? {url}`
- **fr** Français: `Ce n'est pas vous ? {url}`
- **de** Deutsch: `Nicht Sie? {url}`
- **it** Italiano: `Non sei tu? {url}`
- **pt** Português: `Não foi você? {url}`
- **nl** Nederlands: `Bent u dit niet? {url}`
- **pl** Polski: `To nie Ty? {url}`
- **ru** Русский: `Это не вы? {url}`
- **tr** Türkçe: `Siz değil misiniz? {url}`
- **ar** العربية: `لست أنت؟ {url}`
- **hi** हिन्दी: `आपने नहीं माँगी थी? {url}`
- **mr** मराठी: `तुम्ही मागितली नव्हती? {url}`
- **ja** 日本語: `心当たりがない場合：{url}`
- **zh-Hans** 简体中文: `不是你本人？{url}`

### `arc.mail.stop`

- **en** (source, Claude's): No more email from {author}: {url}
- **es** Español: `No recibir más correos de {author}: {url}`
- **fr** Français: `Plus aucun e-mail envoyé par {author} : {url}`
- **de** Deutsch: `Keine E-Mails mehr von {author}: {url}`
- **it** Italiano: `Niente più email da {author}: {url}`
- **pt** Português: `Não receber mais e-mails de {author}: {url}`
- **nl** Nederlands: `Geen e-mail meer van {author}: {url}`
- **pl** Polski: `{author} — bez kolejnych e-maili: {url}`
- **ru** Русский: `Отписаться от писем ({author}): {url}`
- **tr** Türkçe: `E-postaları durdur ({author}): {url}`
- **ar** العربية: `إيقاف رسائل {author}: {url}`
- **hi** हिन्दी: `{author} की ओर से अब कोई ईमेल नहीं: {url}`
- **mr** मराठी: `{author} यांच्याकडून आणखी ईमेल नको: {url}`
- **ja** 日本語: `{author}からのメールを停止：{url}`
- **zh-Hans** 简体中文: `不再接收 {author} 的邮件：{url}`

### `arc.mail.copyLink`

- **en** (source, Claude's): Your copy: {url}
- **es** Español: `Tu ejemplar: {url}`
- **fr** Français: `Votre exemplaire : {url}`
- **de** Deutsch: `Ihr Exemplar: {url}`
- **it** Italiano: `La tua copia: {url}`
- **pt** Português: `O seu exemplar: {url}`
- **nl** Nederlands: `Uw exemplaar: {url}`
- **pl** Polski: `Twój egzemplarz: {url}`
- **ru** Русский: `Ваш экземпляр: {url}`
- **tr** Türkçe: `Kopyanız: {url}`
- **ar** العربية: `نسختك: {url}`
- **hi** हिन्दी: `आपकी प्रति: {url}`
- **mr** मराठी: `तुमची प्रत: {url}`
- **ja** 日本語: `献本はこちら：{url}`
- **zh-Hans** 简体中文: `你的预发本：{url}`

### `arc.mail.kicker`

- **en** (source, Claude's — house style, 2026-11-28): Advance copy
- **es** Español: `Ejemplar anticipado`
- **fr** Français: `Exemplaire en avant-première`
- **de** Deutsch: `Vorab-Exemplar`
- **it** Italiano: `Copia in anteprima`
- **pt** Português: `Exemplar antecipado`
- **nl** Nederlands: `Voorpublicatie-exemplaar`
- **pl** Polski: `Egzemplarz przedpremierowy`
- **ru** Русский: `Сигнальный экземпляр`
- **tr** Türkçe: `Ön okuma kopyası`
- **ar** العربية: `نسخة مسبقة`
- **hi** हिन्दी: `रिलीज़ से पहले की प्रति`
- **mr** मराठी: `प्रकाशनापूर्वीची प्रत`
- **ja** 日本語: `献本`
- **zh-Hans** 简体中文: `预发本`

### `arc.mail.by`

- **en** (source, Claude's — house style, 2026-11-28): by {author}
- **es** Español: `de {author}`
- **fr** Français: `par {author}`
- **de** Deutsch: `von {author}`
- **it** Italiano: `di {author}`
- **pt** Português: `de {author}`
- **nl** Nederlands: `door {author}`
- **pl** Polski: `{author}`
- **ru** Русский: `Автор: {author}`
- **tr** Türkçe: `Yazan: {author}`
- **ar** العربية: `بقلم {author}`
- **hi** हिन्दी: `{author} द्वारा लिखित`
- **mr** मराठी: `लेखन: {author}`
- **ja** 日本語: `{author} 著`
- **zh-Hans** 简体中文: `{author} 著`

### `arc.mail.copy.button`

- **en** (source, Claude's — house style, 2026-11-28): Open your copy
- **es** Español: `Abre tu ejemplar`
- **fr** Français: `Ouvrez votre exemplaire`
- **de** Deutsch: `Ihr Exemplar öffnen`
- **it** Italiano: `Apri la tua copia`
- **pt** Português: `Abra o seu exemplar`
- **nl** Nederlands: `Open uw exemplaar`
- **pl** Polski: `Otwórz swój egzemplarz`
- **ru** Русский: `Открыть экземпляр`
- **tr** Türkçe: `Kopyanızı açın`
- **ar** العربية: `افتح نسختك`
- **hi** हिन्दी: `अपनी प्रति खोलें`
- **mr** मराठी: `तुमची प्रत उघडा`
- **ja** 日本語: `献本を開く`
- **zh-Hans** 简体中文: `打开你的预发本`

### `arc.theAuthor`

- **en** (source, fixed by the plan/spec): the author
- **es** Español: `su autor`
- **fr** Français: `l'auteur`
- **de** Deutsch: `dem Autor`
- **it** Italiano: `chi l'ha scritto`
- **pt** Português: `quem o escreveu`
- **nl** Nederlands: `de auteur`
- **pl** Polski: `autor`
- **ru** Русский: `автор`
- **tr** Türkçe: `yazar`
- **ar** العربية: `المؤلف`
- **hi** हिन्दी: `लेखक`
- **mr** मराठी: `लेखक`
- **ja** 日本語: `著者`
- **zh-Hans** 简体中文: `作者`

### `arc.mail.code.subject`

- **en** (source, Claude's): Your code for {title}
- **es** Español: `Tu código para {title}`
- **fr** Français: `Votre code pour {title}`
- **de** Deutsch: `Ihr Code für {title}`
- **it** Italiano: `Il tuo codice per {title}`
- **pt** Português: `O seu código para {title}`
- **nl** Nederlands: `Uw code voor {title}`
- **pl** Polski: `Twój kod do „{title}”`
- **ru** Русский: `Ваш код для «{title}»`
- **tr** Türkçe: `{title} için kodunuz`
- **ar** العربية: `رمزك لكتاب {title}`
- **hi** हिन्दी: `{title} के लिए आपका कोड`
- **mr** मराठी: `{title} साठी तुमचा कोड`
- **ja** 日本語: `『{title}』の確認コード`
- **zh-Hans** 简体中文: `《{title}》的验证码`

### `arc.mail.code.lead`

- **en** (source, Claude's): Your code is {code}.
- **es** Español: `Tu código es {code}.`
- **fr** Français: `Votre code est {code}.`
- **de** Deutsch: `Ihr Code lautet {code}.`
- **it** Italiano: `Il tuo codice è {code}.`
- **pt** Português: `O seu código é {code}.`
- **nl** Nederlands: `Uw code is {code}.`
- **pl** Polski: `Twój kod to {code}.`
- **ru** Русский: `Ваш код: {code}.`
- **tr** Türkçe: `Kodunuz: {code}.`
- **ar** العربية: `رمزك هو {code}.`
- **hi** हिन्दी: `आपका कोड {code} है।`
- **mr** मराठी: `तुमचा कोड {code} आहे.`
- **ja** 日本語: `確認コードは {code} です。`
- **zh-Hans** 简体中文: `你的验证码是 {code}。`

### `arc.mail.code.body`

- **en** (source, Claude's): Enter it on the page where you asked for an advance copy of {title} from {author}.
- **es** Español: `Escríbelo en la página donde pediste a {author} un ejemplar anticipado de {title}.`
- **fr** Français: `Saisissez-le sur la page où vous avez demandé un exemplaire en avant-première de {title}, offert par {author}.`
- **de** Deutsch: `Geben Sie ihn auf der Seite ein, auf der Sie bei {author} ein Vorab-Exemplar von {title} angefragt haben.`
- **it** Italiano: `Inseriscilo nella pagina in cui hai chiesto a {author} una copia in anteprima di {title}.`
- **pt** Português: `Introduza-o na página onde pediu a {author} um exemplar antecipado de {title}.`
- **nl** Nederlands: `Vul hem in op de pagina waar u {author} om een voorpublicatie-exemplaar van {title} vroeg.`
- **pl** Polski: `Wpisz go na stronie, na której złożono prośbę o egzemplarz przedpremierowy „{title}”, który rozdaje {author}.`
- **ru** Русский: `Введите его на странице, где вы запрашивали сигнальный экземпляр книги «{title}» (автор: {author}).`
- **tr** Türkçe: `Kodu, {author} tarafından sunulan {title} ön okuma kopyasını istediğiniz sayfaya girin.`
- **ar** العربية: `أدخِله في الصفحة التي طلبت فيها نسخة مسبقة من {title} من {author}.`
- **hi** हिन्दी: `इसे उस पेज पर डालें, जहाँ आपने {author} की {title} की रिलीज़ से पहले की प्रति माँगी थी।`
- **mr** मराठी: `जिथे तुम्ही {author} यांच्याकडे {title} ची प्रकाशनापूर्वीची प्रत मागितली, त्या पानावर तो टाका.`
- **ja** 日本語: `{author}の『{title}』の献本を申し込んだページで、このコードを入力してください。`
- **zh-Hans** 简体中文: `请在你向 {author} 申请《{title}》预发本的页面上输入它。`

### `arc.mail.code.link`

- **en** (source, Claude's — final fix wave): Or enter it on this page: {url}
- **es** Español: `O escríbelo en esta página: {url}`
- **fr** Français: `Ou saisissez-le sur cette page : {url}`
- **de** Deutsch: `Oder geben Sie ihn auf dieser Seite ein: {url}`
- **it** Italiano: `Oppure inseriscilo in questa pagina: {url}`
- **pt** Português: `Ou introduza-o nesta página: {url}`
- **nl** Nederlands: `Of vul hem in op deze pagina: {url}`
- **pl** Polski: `Albo wpisz go na tej stronie: {url}`
- **ru** Русский: `Или введите его на этой странице: {url}`
- **tr** Türkçe: `Ya da kodu bu sayfaya girin: {url}`
- **ar** العربية: `أو أدخِله في هذه الصفحة: {url}`
- **hi** हिन्दी: `या इसे इस पेज पर डालें: {url}`
- **mr** मराठी: `किंवा तो या पानावर टाका: {url}`
- **ja** 日本語: `このページで入力することもできます：{url}`
- **zh-Hans** 简体中文: `也可以在这个页面上输入：{url}`

### `arc.mail.code.button`

- **en** (source, Claude's — house style, 2026-11-28): Enter your code
- **es** Español: `Escribe tu código`
- **fr** Français: `Saisissez votre code`
- **de** Deutsch: `Code eingeben`
- **it** Italiano: `Inserisci il tuo codice`
- **pt** Português: `Introduza o seu código`
- **nl** Nederlands: `Vul uw code in`
- **pl** Polski: `Wpisz kod`
- **ru** Русский: `Введите код`
- **tr** Türkçe: `Kodunuzu girin`
- **ar** العربية: `أدخل رمزك`
- **hi** हिन्दी: `अपना कोड डालें`
- **mr** मराठी: `तुमचा कोड टाका`
- **ja** 日本語: `確認コードを入力`
- **zh-Hans** 简体中文: `输入验证码`

### `arc.mail.code.for`

- **en** (source, Claude's — final fix wave): This code is for {name}. If that isn't you, don't enter it: ask for a new code with your own name instead.
- **es** Español: `Este código es para {name}. Si no eres tú, no lo escribas: pide un código nuevo con tu propio nombre.`
- **fr** Français: `Ce code est pour {name}. Si ce n'est pas vous, ne le saisissez pas : demandez plutôt un nouveau code à votre nom.`
- **de** Deutsch: `Dieser Code gilt für {name}. Wenn Sie das nicht sind, geben Sie ihn nicht ein: Fordern Sie stattdessen einen neuen Code mit Ihrem eigenen Namen an.`
- **it** Italiano: `Questo codice è per {name}. Se non sei tu, non inserirlo: chiedi invece un nuovo codice con il tuo nome.`
- **pt** Português: `Este código é para {name}. Se não for o seu nome, não o introduza: peça antes um novo código com o seu próprio nome.`
- **nl** Nederlands: `Deze code is voor {name}. Bent u dat niet, vul hem dan niet in, maar vraag een nieuwe code aan met uw eigen naam.`
- **pl** Polski: `Ten kod jest dla osoby: {name}. Jeśli to nie Ty, nie wpisuj go, tylko poproś o nowy kod na własne imię.`
- **ru** Русский: `Этот код выдан на имя: {name}. Если это не вы, не вводите его, а запросите новый код на своё имя.`
- **tr** Türkçe: `Bu kod şu kişi için: {name}. Bu siz değilseniz kodu girmeyin; bunun yerine kendi adınızla yeni bir kod isteyin.`
- **ar** العربية: `هذا الرمز مخصّص لـ {name}. إن لم يكن هذا أنت، فلا تُدخِله، واطلب بدلًا منه رمزًا جديدًا باسمك.`
- **hi** हिन्दी: `यह कोड {name} के लिए है। अगर यह आप नहीं हैं, तो इसे न डालें, बल्कि अपने नाम से नया कोड माँगें।`
- **mr** मराठी: `हा कोड {name} यांच्यासाठी आहे. ते तुम्ही नसाल, तर तो टाकू नका; त्याऐवजी तुमच्या स्वतःच्या नावाने नवीन कोड मागवा.`
- **ja** 日本語: `このコードは{name}さん用です。ご本人でない場合は入力せず、ご自分のお名前で新しいコードを申請してください。`
- **zh-Hans** 简体中文: `这个验证码是给 {name} 的。如果这不是你，请不要输入，改用你自己的名字重新获取验证码。`

### `arc.mail.code.ignore`

- **en** (source, Claude's): If you didn't ask for a copy, you can ignore this email.
- **es** Español: `Si no pediste ningún ejemplar, puedes ignorar este correo.`
- **fr** Français: `Si vous n'avez pas demandé d'exemplaire, vous pouvez ignorer cet e-mail.`
- **de** Deutsch: `Wenn Sie kein Exemplar angefragt haben, können Sie diese E-Mail ignorieren.`
- **it** Italiano: `Se non hai chiesto nessuna copia, puoi ignorare questa email.`
- **pt** Português: `Se não pediu nenhum exemplar, pode ignorar este e-mail.`
- **nl** Nederlands: `Hebt u geen exemplaar aangevraagd, dan kunt u deze e-mail negeren.`
- **pl** Polski: `Jeśli ta prośba nie pochodzi od Ciebie, możesz zignorować ten e-mail.`
- **ru** Русский: `Если вы не запрашивали экземпляр, просто проигнорируйте это письмо.`
- **tr** Türkçe: `Kopya istemediyseniz bu e-postayı yok sayabilirsiniz.`
- **ar** العربية: `إن لم تطلب نسخة، يمكنك تجاهل هذه الرسالة.`
- **hi** हिन्दी: `अगर आपने कोई प्रति नहीं माँगी थी, तो इस ईमेल को अनदेखा करें।`
- **mr** मराठी: `तुम्ही प्रत मागितली नसेल, तर हा ईमेल दुर्लक्षित करा.`
- **ja** 日本語: `献本を申し込んだ覚えがない場合は、このメールを無視してください。`
- **zh-Hans** 简体中文: `如果你没有申请过，可以忽略这封邮件。`

### `arc.mail.ready.subject`

- **en** (source, Claude's): Your advance copy of {title}
- **es** Español: `Tu ejemplar anticipado de {title}`
- **fr** Français: `Votre exemplaire en avant-première de {title}`
- **de** Deutsch: `Ihr Vorab-Exemplar von {title}`
- **it** Italiano: `La tua copia in anteprima di {title}`
- **pt** Português: `O seu exemplar antecipado de {title}`
- **nl** Nederlands: `Uw voorpublicatie-exemplaar van {title}`
- **pl** Polski: `Twój egzemplarz przedpremierowy „{title}”`
- **ru** Русский: `Ваш сигнальный экземпляр «{title}»`
- **tr** Türkçe: `{title} ön okuma kopyanız`
- **ar** العربية: `نسختك المسبقة من {title}`
- **hi** हिन्दी: `{title} की आपकी रिलीज़ से पहले की प्रति`
- **mr** मराठी: `{title} ची तुमची प्रकाशनापूर्वीची प्रत`
- **ja** 日本語: `『{title}』の献本をお届けします`
- **zh-Hans** 简体中文: `你的《{title}》预发本`

### `arc.mail.ready.lead`

- **en** (source, Claude's): Here is your advance copy of {title} from {author}.
- **es** Español: `Aquí tienes tu ejemplar anticipado de {title}, enviado por {author}.`
- **fr** Français: `Voici votre exemplaire en avant-première de {title}, envoyé par {author}.`
- **de** Deutsch: `Hier ist Ihr Vorab-Exemplar von {title}, gesendet von {author}.`
- **it** Italiano: `Ecco la tua copia in anteprima di {title}, inviata da {author}.`
- **pt** Português: `Aqui está o seu exemplar antecipado de {title}, enviado por {author}.`
- **nl** Nederlands: `Hier is uw voorpublicatie-exemplaar van {title}, verzonden door {author}.`
- **pl** Polski: `Oto Twój egzemplarz przedpremierowy „{title}”, który wysyła {author}.`
- **ru** Русский: `Вот ваш сигнальный экземпляр книги «{title}». Автор: {author}.`
- **tr** Türkçe: `{author} tarafından gönderilen {title} ön okuma kopyanız burada.`
- **ar** العربية: `إليك نسختك المسبقة من {title}، من {author}.`
- **hi** हिन्दी: `यह रही {author} की ओर से {title} की आपकी रिलीज़ से पहले की प्रति।`
- **mr** मराठी: `{author} यांच्याकडून {title} ची तुमची प्रकाशनापूर्वीची प्रत ही घ्या.`
- **ja** 日本語: `{author}から『{title}』の献本が届きました。`
- **zh-Hans** 简体中文: `这是 {author} 送给你的《{title}》预发本。`

### `arc.mail.pending.subject`

- **en** (source, Claude's): Your request for {title} is waiting for {author}
- **es** Español: `Tu solicitud de {title} está esperando a {author}`
- **fr** Français: `Votre demande pour {title} est transmise à {author}`
- **de** Deutsch: `Ihre Anfrage für {title} wartet auf eine Antwort von {author}`
- **it** Italiano: `La tua richiesta per {title} attende la risposta di {author}`
- **pt** Português: `O seu pedido de {title} aguarda resposta de {author}`
- **nl** Nederlands: `Uw aanvraag voor {title} wacht op {author}`
- **pl** Polski: `Twoja prośba o „{title}” czeka, aż odpowie {author}`
- **ru** Русский: `{author}: ваша заявка на «{title}» ждёт решения`
- **tr** Türkçe: `{title} isteğiniz yanıt bekliyor: {author}`
- **ar** العربية: `طلبك لكتاب {title} بانتظار ردّ {author}`
- **hi** हिन्दी: `{title} के लिए आपका अनुरोध {author} के पास है`
- **mr** मराठी: `{title} साठीची तुमची विनंती {author} यांच्याकडे प्रलंबित आहे`
- **ja** 日本語: `『{title}』のお申し込みは{author}の確認待ちです`
- **zh-Hans** 简体中文: `你对《{title}》的申请正在等待 {author} 处理`

### `arc.mail.pending.lead`

- **en** (source, Claude's): Thank you for asking for an advance copy of {title}.
- **es** Español: `Gracias por pedir un ejemplar anticipado de {title}.`
- **fr** Français: `Merci d'avoir demandé un exemplaire en avant-première de {title}.`
- **de** Deutsch: `Danke, dass Sie ein Vorab-Exemplar von {title} angefragt haben.`
- **it** Italiano: `Grazie per aver chiesto una copia in anteprima di {title}.`
- **pt** Português: `Obrigado por pedir um exemplar antecipado de {title}.`
- **nl** Nederlands: `Bedankt dat u een voorpublicatie-exemplaar van {title} hebt aangevraagd.`
- **pl** Polski: `Dziękujemy za prośbę o egzemplarz przedpremierowy „{title}”.`
- **ru** Русский: `Спасибо, что запросили сигнальный экземпляр книги «{title}».`
- **tr** Türkçe: `{title} için ön okuma kopyası istediğiniz için teşekkürler.`
- **ar** العربية: `شكرًا لطلبك نسخة مسبقة من {title}.`
- **hi** हिन्दी: `{title} की रिलीज़ से पहले की प्रति माँगने के लिए धन्यवाद।`
- **mr** मराठी: `{title} ची प्रकाशनापूर्वीची प्रत मागितल्याबद्दल धन्यवाद.`
- **ja** 日本語: `『{title}』の献本にお申し込みいただき、ありがとうございます。`
- **zh-Hans** 简体中文: `感谢你申请《{title}》的预发本。`

### `arc.mail.pending.body`

- **en** (source, Claude's): {author} looks at each request. You will get one more email when they decide.
- **es** Español: `{author} revisa cada solicitud. Recibirás un correo más cuando haya una decisión.`
- **fr** Français: `{author} examine chaque demande. Vous recevrez un e-mail de plus une fois la décision prise.`
- **de** Deutsch: `Jede Anfrage wird von {author} geprüft. Sie erhalten noch eine E-Mail, sobald die Entscheidung gefallen ist.`
- **it** Italiano: `{author} esamina ogni richiesta. Riceverai un'altra email quando ci sarà una decisione.`
- **pt** Português: `{author} analisa cada pedido. Receberá mais um e-mail quando houver uma decisão.`
- **nl** Nederlands: `{author} bekijkt elke aanvraag. U krijgt nog één e-mail zodra er een besluit is.`
- **pl** Polski: `{author} przegląda każdą prośbę. Gdy zapadnie decyzja, dostaniesz jeszcze jeden e-mail.`
- **ru** Русский: `{author} рассматривает каждую заявку. Когда решение будет принято, вы получите ещё одно письмо.`
- **tr** Türkçe: `{author} her isteği inceler. Karar verildiğinde bir e-posta daha alacaksınız.`
- **ar** العربية: `تُراجَع الطلبات واحدًا واحدًا لدى {author}. ستصلك رسالة أخرى عند اتخاذ القرار.`
- **hi** हिन्दी: `हर अनुरोध पर फ़ैसला {author} का होता है। फ़ैसला होने पर आपको एक और ईमेल मिलेगा।`
- **mr** मराठी: `{author} प्रत्येक विनंती पाहतात. त्यांनी निर्णय घेतल्यावर तुम्हाला आणखी एक ईमेल येईल.`
- **ja** 日本語: `{author}がお申し込みを一件ずつ確認します。結果が決まりしだい、もう一通メールをお送りします。`
- **zh-Hans** 简体中文: `{author} 会逐一查看每份申请。有结果时，你会再收到一封邮件。`

### `arc.mail.approved.subject`

- **en** (source, Claude's): {author} approved your request for {title}
- **es** Español: `{author} ha aprobado tu solicitud de {title}`
- **fr** Français: `{author} a accepté votre demande pour {title}`
- **de** Deutsch: `Ihre Anfrage für {title} wurde von {author} angenommen`
- **it** Italiano: `{author} ha approvato la tua richiesta per {title}`
- **pt** Português: `{author} aprovou o seu pedido de {title}`
- **nl** Nederlands: `{author} heeft uw aanvraag voor {title} goedgekeurd`
- **pl** Polski: `{author} zgadza się na Twoją prośbę o „{title}”`
- **ru** Русский: `{author}: ваша заявка на «{title}» одобрена`
- **tr** Türkçe: `{author}, {title} isteğinizi onayladı`
- **ar** العربية: `تمت الموافقة على طلبك لكتاب {title} من {author}`
- **hi** हिन्दी: `{author} ने {title} के लिए आपका अनुरोध मंज़ूर कर दिया`
- **mr** मराठी: `{author} यांनी {title} साठीची तुमची विनंती मंजूर केली`
- **ja** 日本語: `{author}が『{title}』のお申し込みを承認しました`
- **zh-Hans** 简体中文: `{author} 已批准你对《{title}》的申请`

### `arc.mail.approved.lead`

- **en** (source, Claude's): {author} approved your request. Here is your advance copy of {title}.
- **es** Español: `{author} ha aprobado tu solicitud. Aquí tienes tu ejemplar anticipado de {title}.`
- **fr** Français: `{author} a accepté votre demande. Voici votre exemplaire en avant-première de {title}.`
- **de** Deutsch: `Ihre Anfrage wurde von {author} angenommen. Hier ist Ihr Vorab-Exemplar von {title}.`
- **it** Italiano: `{author} ha approvato la tua richiesta. Ecco la tua copia in anteprima di {title}.`
- **pt** Português: `{author} aprovou o seu pedido. Aqui está o seu exemplar antecipado de {title}.`
- **nl** Nederlands: `{author} heeft uw aanvraag goedgekeurd. Hier is uw voorpublicatie-exemplaar van {title}.`
- **pl** Polski: `{author} zgadza się na Twoją prośbę. Oto Twój egzemplarz przedpremierowy „{title}”.`
- **ru** Русский: `{author}: ваша заявка одобрена. Вот ваш сигнальный экземпляр книги «{title}».`
- **tr** Türkçe: `{author} isteğinizi onayladı. {title} ön okuma kopyanız burada.`
- **ar** العربية: `تمت موافقة {author} على طلبك. إليك نسختك المسبقة من {title}.`
- **hi** हिन्दी: `{author} ने आपका अनुरोध मंज़ूर कर दिया है। यह रही {title} की आपकी रिलीज़ से पहले की प्रति।`
- **mr** मराठी: `{author} यांनी तुमची विनंती मंजूर केली. {title} ची तुमची प्रकाशनापूर्वीची प्रत ही घ्या.`
- **ja** 日本語: `{author}がお申し込みを承認しました。『{title}』の献本はこちらです。`
- **zh-Hans** 简体中文: `{author} 已批准你的申请。这是你的《{title}》预发本。`

### `arc.mail.declined.subject`

- **en** (source, Claude's): Your request for {title}
- **es** Español: `Tu solicitud de {title}`
- **fr** Français: `Votre demande pour {title}`
- **de** Deutsch: `Ihre Anfrage für {title}`
- **it** Italiano: `La tua richiesta per {title}`
- **pt** Português: `O seu pedido de {title}`
- **nl** Nederlands: `Uw aanvraag voor {title}`
- **pl** Polski: `Twoja prośba o „{title}”`
- **ru** Русский: `Ваша заявка на «{title}»`
- **tr** Türkçe: `{title} isteğiniz`
- **ar** العربية: `طلبك لكتاب {title}`
- **hi** हिन्दी: `{title} के लिए आपका अनुरोध`
- **mr** मराठी: `{title} साठीची तुमची विनंती`
- **ja** 日本語: `『{title}』のお申し込みについて`
- **zh-Hans** 简体中文: `你对《{title}》的申请`

### `arc.mail.declined.lead`

- **en** (source, Claude's): {author} is not sending you an advance copy of {title} this time.
- **es** Español: `Esta vez, {author} no te enviará un ejemplar anticipado de {title}.`
- **fr** Français: `{author} ne vous enverra pas d'exemplaire en avant-première de {title} cette fois-ci.`
- **de** Deutsch: `Diesmal erhalten Sie von {author} kein Vorab-Exemplar von {title}.`
- **it** Italiano: `Questa volta {author} non ti invierà una copia in anteprima di {title}.`
- **pt** Português: `Desta vez, {author} não lhe vai enviar um exemplar antecipado de {title}.`
- **nl** Nederlands: `{author} stuurt u deze keer geen voorpublicatie-exemplaar van {title}.`
- **pl** Polski: `{author} tym razem nie wyśle Ci egzemplarza przedpremierowego „{title}”.`
- **ru** Русский: `{author} в этот раз не отправит вам сигнальный экземпляр книги «{title}».`
- **tr** Türkçe: `{author} bu kez size {title} ön okuma kopyası göndermiyor.`
- **ar** العربية: `لن تصلك نسخة مسبقة من {title} من {author} هذه المرة.`
- **hi** हिन्दी: `इस बार {author} की ओर से आपको {title} की रिलीज़ से पहले की प्रति नहीं भेजी जाएगी।`
- **mr** मराठी: `या वेळी {author} यांच्याकडून तुम्हाला {title} ची प्रकाशनापूर्वीची प्रत पाठवली जाणार नाही.`
- **ja** 日本語: `今回は、{author}から『{title}』の献本をお送りすることはできません。`
- **zh-Hans** 简体中文: `这次 {author} 不会给你寄送《{title}》的预发本。`

### `arc.mail.declined.body`

- **en** (source, Claude's): Thank you for asking.
- **es** Español: `Gracias por pedirlo.`
- **fr** Français: `Merci d'avoir demandé.`
- **de** Deutsch: `Danke für Ihre Anfrage.`
- **it** Italiano: `Grazie per averla chiesta.`
- **pt** Português: `Obrigado por ter pedido.`
- **nl** Nederlands: `Bedankt voor uw aanvraag.`
- **pl** Polski: `Dziękujemy za prośbę.`
- **ru** Русский: `Спасибо за заявку.`
- **tr** Türkçe: `İsteğiniz için teşekkürler.`
- **ar** العربية: `شكرًا لطلبك.`
- **hi** हिन्दी: `माँगने के लिए धन्यवाद।`
- **mr** मराठी: `विचारल्याबद्दल धन्यवाद.`
- **ja** 日本語: `お申し込みいただき、ありがとうございました。`
- **zh-Hans** 简体中文: `感谢你的申请。`

### `arc.claim.title`

- **en** (source, fixed by the plan/spec): {title} — an advance copy from {author}
- **es** Español: `{title} — un ejemplar anticipado de {author}`
- **fr** Français: `{title} — un exemplaire en avant-première offert par {author}`
- **de** Deutsch: `{title} — ein Vorab-Exemplar von {author}`
- **it** Italiano: `{title} — una copia in anteprima da {author}`
- **pt** Português: `{title} — um exemplar antecipado oferecido por {author}`
- **nl** Nederlands: `{title} — een voorpublicatie-exemplaar van {author}`
- **pl** Polski: `„{title}” — egzemplarz przedpremierowy, który rozdaje {author}`
- **ru** Русский: `«{title}» — сигнальный экземпляр. Автор: {author}`
- **tr** Türkçe: `{title} — {author} tarafından bir ön okuma kopyası`
- **ar** العربية: `{title} — نسخة مسبقة من {author}`
- **hi** हिन्दी: `{title} — {author} की ओर से रिलीज़ से पहले की प्रति`
- **mr** मराठी: `{title} — {author} यांच्याकडून प्रकाशनापूर्वीची प्रत`
- **ja** 日本語: `『{title}』 — {author}からの献本`
- **zh-Hans** 简体中文: `《{title}》——来自 {author} 的预发本`

### `arc.claim.lede`

- **en** (source, fixed by the plan/spec): {author} is giving early copies to readers before {date}.
- **es** Español: `{author} regala ejemplares anticipados a lectores antes del {date}.`
- **fr** Français: `{author} offre des exemplaires en avant-première à des lecteurs avant le {date}.`
- **de** Deutsch: `Vor dem {date} gibt es von {author} Vorab-Exemplare für Leser.`
- **it** Italiano: `{author} regala copie in anteprima ai lettori prima del {date}.`
- **pt** Português: `{author} está a oferecer exemplares antecipados a leitores antes de {date}.`
- **nl** Nederlands: `{author} geeft vóór {date} voorpublicatie-exemplaren aan lezers.`
- **pl** Polski: `{author} rozdaje czytelnikom egzemplarze przedpremierowe przed {date}.`
- **ru** Русский: `{author} дарит читателям сигнальные экземпляры до {date}.`
- **tr** Türkçe: `{author}, {date} tarihinden önce okurlara ön okuma kopyaları veriyor.`
- **ar** العربية: `تُقدَّم نسخ مسبقة من {author} للقرّاء قبل {date}.`
- **hi** हिन्दी: `{date} से पहले पाठकों को {author} की ओर से शुरुआती प्रतियाँ दी जा रही हैं।`
- **mr** मराठी: `{author} {date} पूर्वी वाचकांना सुरुवातीच्या प्रती देत आहेत.`
- **ja** 日本語: `{author}が、{date}より前に読者へ献本をお届けしています。`
- **zh-Hans** 简体中文: `{author} 正在 {date} 之前把预发本送给读者。`

### `arc.claim.review`

- **en** (source, fixed by the plan/spec): If you'd like to review it after reading, you're welcome to. It's never required.
- **es** Español: `Si quieres reseñarlo después de leerlo, puedes hacerlo. Nunca es obligatorio.`
- **fr** Français: `Si vous souhaitez donner votre avis sur ce livre après l'avoir lu, libre à vous. Ce n'est jamais obligatoire.`
- **de** Deutsch: `Wenn Sie es nach dem Lesen rezensieren möchten, sind Sie herzlich dazu eingeladen. Pflicht ist das nie.`
- **it** Italiano: `Se dopo averlo letto vuoi recensirlo, fallo pure. Non è mai obbligatorio.`
- **pt** Português: `Se quiser fazer uma crítica depois de o ler, esteja à vontade. Nunca é obrigatório.`
- **nl** Nederlands: `Als u het na het lezen wilt recenseren, mag dat graag. Het is nooit verplicht.`
- **pl** Polski: `Jeśli po lekturze zechcesz napisać recenzję, śmiało. Nigdy nie jest to obowiązkowe.`
- **ru** Русский: `Если после прочтения захотите написать отзыв — пожалуйста. Это никогда не обязательно.`
- **tr** Türkçe: `Okuduktan sonra yorum yazmak isterseniz yazabilirsiniz. Bu hiçbir zaman zorunlu değildir.`
- **ar** العربية: `إن رغبت في مراجعته بعد قراءته، فأهلًا بذلك. وليس ذلك مطلوبًا أبدًا.`
- **hi** हिन्दी: `अगर आप पढ़ने के बाद इसका रिव्यू लिखना चाहें, तो आपका स्वागत है। यह कभी ज़रूरी नहीं है।`
- **mr** मराठी: `वाचून झाल्यावर तुम्हाला परीक्षण लिहायचे असेल, तर तुमचे स्वागत आहे. ते कधीही आवश्यक नाही.`
- **ja** 日本語: `読み終えたあとでレビューを書きたいと思ったら、どうぞご自由に。書く必要はまったくありません。`
- **zh-Hans** 简体中文: `如果你读完后想写书评，非常欢迎。这从来都不是硬性要求。`

### `arc.claim.cover`

- **en** (source, Claude's): The cover of {title}
- **es** Español: `La cubierta de {title}`
- **fr** Français: `La couverture de {title}`
- **de** Deutsch: `Das Cover von {title}`
- **it** Italiano: `La copertina di {title}`
- **pt** Português: `A capa de {title}`
- **nl** Nederlands: `Het omslag van {title}`
- **pl** Polski: `Okładka „{title}”`
- **ru** Русский: `Обложка книги «{title}»`
- **tr** Türkçe: `{title} kapağı`
- **ar** العربية: `غلاف {title}`
- **hi** हिन्दी: `{title} का कवर`
- **mr** मराठी: `{title} चे मुखपृष्ठ`
- **ja** 日本語: `『{title}』の表紙`
- **zh-Hans** 简体中文: `《{title}》的封面`

### `arc.claim.name`

- **en** (source, Claude's): Your name
- **es** Español: `Tu nombre`
- **fr** Français: `Votre nom`
- **de** Deutsch: `Ihr Name`
- **it** Italiano: `Il tuo nome`
- **pt** Português: `O seu nome`
- **nl** Nederlands: `Uw naam`
- **pl** Polski: `Twoje imię`
- **ru** Русский: `Ваше имя`
- **tr** Türkçe: `Adınız`
- **ar** العربية: `اسمك`
- **hi** हिन्दी: `आपका नाम`
- **mr** मराठी: `तुमचे नाव`
- **ja** 日本語: `お名前`
- **zh-Hans** 简体中文: `你的名字`

### `arc.claim.email`

- **en** (source, Claude's): Your email
- **es** Español: `Tu correo electrónico`
- **fr** Français: `Votre adresse e-mail`
- **de** Deutsch: `Ihre E-Mail-Adresse`
- **it** Italiano: `La tua email`
- **pt** Português: `O seu e-mail`
- **nl** Nederlands: `Uw e-mailadres`
- **pl** Polski: `Twój e-mail`
- **ru** Русский: `Ваша электронная почта`
- **tr** Türkçe: `E-posta adresiniz`
- **ar** العربية: `بريدك الإلكتروني`
- **hi** हिन्दी: `आपका ईमेल`
- **mr** मराठी: `तुमचा ईमेल`
- **ja** 日本語: `メールアドレス`
- **zh-Hans** 简体中文: `你的邮箱`

### `arc.claim.profile`

- **en** (source, fixed by the plan/spec): A Goodreads or Amazon profile link
- **es** Español: `Un enlace a tu perfil de Goodreads o Amazon`
- **fr** Français: `Un lien vers votre profil Goodreads ou Amazon`
- **de** Deutsch: `Ein Link zu Ihrem Goodreads- oder Amazon-Profil`
- **it** Italiano: `Un link al tuo profilo Goodreads o Amazon`
- **pt** Português: `Um link para o seu perfil no Goodreads ou na Amazon`
- **nl** Nederlands: `Een link naar uw Goodreads- of Amazon-profiel`
- **pl** Polski: `Link do Twojego profilu w Goodreads lub Amazon`
- **ru** Русский: `Ссылка на ваш профиль в Goodreads или Amazon`
- **tr** Türkçe: `Goodreads veya Amazon profil bağlantınız`
- **ar** العربية: `رابط ملفك الشخصي على Goodreads أو Amazon`
- **hi** हिन्दी: `Goodreads या Amazon प्रोफ़ाइल का लिंक`
- **mr** मराठी: `Goodreads किंवा Amazon प्रोफाइलची लिंक`
- **ja** 日本語: `GoodreadsまたはAmazonのプロフィールのリンク`
- **zh-Hans** 简体中文: `你的 Goodreads 或 Amazon 个人主页链接`

### `arc.claim.profileNote`

- **en** (source, Claude's): {author} sees this link as text. Beuk never opens it.
- **es** Español: `{author} ve este enlace como texto. Beuk nunca lo abre.`
- **fr** Français: `{author} voit ce lien sous forme de texte. Beuk ne l'ouvre jamais.`
- **de** Deutsch: `Bei {author} erscheint dieser Link nur als Text. Beuk öffnet ihn nie.`
- **it** Italiano: `{author} vede questo link come testo. Beuk non lo apre mai.`
- **pt** Português: `{author} vê este link como texto. O Beuk nunca o abre.`
- **nl** Nederlands: `{author} ziet deze link als tekst. Beuk opent hem nooit.`
- **pl** Polski: `{author} widzi ten link jako tekst. Beuk nigdy go nie otwiera.`
- **ru** Русский: `{author} видит эту ссылку как текст. Beuk никогда её не открывает.`
- **tr** Türkçe: `{author} bu bağlantıyı metin olarak görür. Beuk onu asla açmaz.`
- **ar** العربية: `يظهر هذا الرابط عند {author} نصًّا فقط. لا يفتحه Beuk أبدًا.`
- **hi** हिन्दी: `{author} को यह लिंक सिर्फ़ टेक्स्ट के रूप में दिखता है। Beuk इसे कभी नहीं खोलता।`
- **mr** मराठी: `{author} यांना ही लिंक फक्त मजकूर म्हणून दिसते. Beuk ती कधीही उघडत नाही.`
- **ja** 日本語: `このリンクは{author}にテキストとして表示されます。Beukがリンクを開くことはありません。`
- **zh-Hans** 简体中文: `{author} 看到的只是这个链接的文字。Beuk 从不打开它。`

### `arc.claim.approvalNote`

- **en** (source, Claude's): {author} looks at each request and answers by email.
- **es** Español: `{author} revisa cada solicitud y responde por correo.`
- **fr** Français: `{author} examine chaque demande et répond par e-mail.`
- **de** Deutsch: `Jede Anfrage wird von {author} geprüft und per E-Mail beantwortet.`
- **it** Italiano: `{author} esamina ogni richiesta e risponde via email.`
- **pt** Português: `{author} analisa cada pedido e responde por e-mail.`
- **nl** Nederlands: `{author} bekijkt elke aanvraag en antwoordt per e-mail.`
- **pl** Polski: `{author} przegląda każdą prośbę i odpowiada e-mailem.`
- **ru** Русский: `{author} рассматривает каждую заявку и отвечает по почте.`
- **tr** Türkçe: `{author} her isteği inceler ve e-postayla yanıt verir.`
- **ar** العربية: `تُراجَع الطلبات واحدًا واحدًا لدى {author}، ويصلك الردّ بالبريد الإلكتروني.`
- **hi** हिन्दी: `हर अनुरोध पर फ़ैसला {author} का होता है, और जवाब ईमेल से आता है।`
- **mr** मराठी: `{author} प्रत्येक विनंती पाहतात आणि ईमेलने उत्तर देतात.`
- **ja** 日本語: `{author}がお申し込みを一件ずつ確認し、メールでお返事します。`
- **zh-Hans** 简体中文: `{author} 会逐一查看每份申请，并通过邮件答复。`

### `arc.claim.codeNote`

- **en** (source, Claude's): Beuk will email you a 6-digit code to confirm the address.
- **es** Español: `Beuk te enviará por correo un código de 6 dígitos para confirmar la dirección.`
- **fr** Français: `Beuk vous enverra par e-mail un code à 6 chiffres pour confirmer l'adresse.`
- **de** Deutsch: `Beuk schickt Ihnen per E-Mail einen 6-stelligen Code, um die Adresse zu bestätigen.`
- **it** Italiano: `Beuk ti invierà via email un codice di 6 cifre per confermare l'indirizzo.`
- **pt** Português: `O Beuk vai enviar-lhe por e-mail um código de 6 dígitos para confirmar o endereço.`
- **nl** Nederlands: `Beuk mailt u een code van 6 cijfers om het adres te bevestigen.`
- **pl** Polski: `Beuk wyśle Ci e-mailem 6-cyfrowy kod, by potwierdzić adres.`
- **ru** Русский: `Beuk пришлёт вам на почту 6-значный код, чтобы подтвердить адрес.`
- **tr** Türkçe: `Beuk, adresi doğrulamak için size e-postayla 6 haneli bir kod gönderecek.`
- **ar** العربية: `سيرسل إليك Beuk رمزًا من 6 أرقام بالبريد الإلكتروني لتأكيد العنوان.`
- **hi** हिन्दी: `पता पक्का करने के लिए Beuk आपको ईमेल पर 6 अंकों का कोड भेजेगा।`
- **mr** मराठी: `पत्ता निश्चित करण्यासाठी Beuk तुम्हाला ईमेलवर 6 अंकी कोड पाठवेल.`
- **ja** 日本語: `アドレスの確認のため、Beukから6桁のコードをメールでお送りします。`
- **zh-Hans** 简体中文: `Beuk 会给你发送一个 6 位数验证码，用来确认邮箱地址。`

### `arc.claim.honeypot`

- **en** (source, Claude's): Leave this empty
- **es** Español: `Deja esto vacío`
- **fr** Français: `Laissez ce champ vide`
- **de** Deutsch: `Dieses Feld leer lassen`
- **it** Italiano: `Lascia vuoto questo campo`
- **pt** Português: `Deixe este campo vazio`
- **nl** Nederlands: `Laat dit leeg`
- **pl** Polski: `Zostaw to pole puste`
- **ru** Русский: `Оставьте это поле пустым`
- **tr** Türkçe: `Burayı boş bırakın`
- **ar** العربية: `اترك هذا الحقل فارغًا`
- **hi** हिन्दी: `इसे खाली छोड़ें`
- **mr** मराठी: `हे रिकामे ठेवा`
- **ja** 日本語: `この欄は空のままにしてください`
- **zh-Hans** 简体中文: `请留空`

### `arc.claim.submit`

- **en** (source, fixed by the plan/spec): Get my copy
- **es** Español: `Quiero mi ejemplar`
- **fr** Français: `Recevoir mon exemplaire`
- **de** Deutsch: `Mein Exemplar anfordern`
- **it** Italiano: `Richiedi la mia copia`
- **pt** Português: `Quero o meu exemplar`
- **nl** Nederlands: `Mijn exemplaar aanvragen`
- **pl** Polski: `Odbierz egzemplarz`
- **ru** Русский: `Получить экземпляр`
- **tr** Türkçe: `Kopyamı al`
- **ar** العربية: `اطلب نسختي`
- **hi** हिन्दी: `मेरी प्रति पाएँ`
- **mr** मराठी: `माझी प्रत मिळवा`
- **ja** 日本語: `献本を受け取る`
- **zh-Hans** 简体中文: `领取我的预发本`

### `arc.claim.stampNote`

- **en** (source, fixed by the plan/spec): Your copy will show your name and email on its copyright page.
- **es** Español: `Tu ejemplar mostrará tu nombre y tu correo en la página de derechos de autor.`
- **fr** Français: `Votre exemplaire portera votre nom et votre adresse e-mail sur sa page de copyright.`
- **de** Deutsch: `Ihr Exemplar wird Ihren Namen und Ihre E-Mail-Adresse auf der Copyright-Seite zeigen.`
- **it** Italiano: `La tua copia mostrerà il tuo nome e la tua email nella pagina del copyright.`
- **pt** Português: `O seu exemplar vai mostrar o seu nome e o seu e-mail na página de direitos de autor.`
- **nl** Nederlands: `Uw exemplaar toont straks uw naam en e-mailadres op de copyrightpagina.`
- **pl** Polski: `Twój egzemplarz pokaże Twoje imię i adres e-mail na stronie z prawami autorskimi.`
- **ru** Русский: `В вашем экземпляре на странице с авторскими правами будут указаны ваше имя и адрес почты.`
- **tr** Türkçe: `Kopyanızın telif hakkı sayfasında adınız ve e-posta adresiniz yer alacak.`
- **ar** العربية: `ستُظهر نسختك اسمك وبريدك الإلكتروني في صفحة حقوق النشر.`
- **hi** हिन्दी: `आपकी प्रति के कॉपीराइट पेज पर आपका नाम और ईमेल दिखेगा।`
- **mr** मराठी: `तुमच्या प्रतीच्या कॉपीराइट पानावर तुमचे नाव आणि ईमेल दिसेल.`
- **ja** 日本語: `献本の著作権ページには、お名前とメールアドレスが入ります。`
- **zh-Hans** 简体中文: `你的这一份会在版权页上印有你的姓名和邮箱。`

### `arc.claim.err.closed`

- **en** (source, Claude's): Sign-ups for this advance copy have closed.
- **es** Español: `Las inscripciones para este ejemplar anticipado están cerradas.`
- **fr** Français: `Les inscriptions pour cet exemplaire en avant-première sont closes.`
- **de** Deutsch: `Die Anmeldung für dieses Vorab-Exemplar ist geschlossen.`
- **it** Italiano: `Le iscrizioni per questa copia in anteprima sono chiuse.`
- **pt** Português: `As inscrições para este exemplar antecipado estão fechadas.`
- **nl** Nederlands: `De aanmelding voor dit voorpublicatie-exemplaar is gesloten.`
- **pl** Polski: `Zapisy na ten egzemplarz przedpremierowy są zamknięte.`
- **ru** Русский: `Запись на этот сигнальный экземпляр закрыта.`
- **tr** Türkçe: `Bu ön okuma kopyası için kayıtlar kapandı.`
- **ar** العربية: `أُغلق التسجيل لهذه النسخة المسبقة.`
- **hi** हिन्दी: `इस रिलीज़ से पहले की प्रति के लिए साइन अप बंद हो चुके हैं।`
- **mr** मराठी: `या प्रकाशनापूर्वीच्या प्रतीसाठी नोंदणी बंद झाली आहे.`
- **ja** 日本語: `この献本の申し込みは締め切りました。`
- **zh-Hans** 简体中文: `这本预发本的报名已经截止。`

### `arc.claim.err.full`

- **en** (source, Claude's): Every copy has been claimed. Thank you for asking.
- **es** Español: `Ya se han pedido todos los ejemplares. Gracias por pedirlo.`
- **fr** Français: `Tous les exemplaires ont été demandés. Merci d'avoir demandé.`
- **de** Deutsch: `Alle Exemplare sind vergeben. Danke für Ihre Anfrage.`
- **it** Italiano: `Tutte le copie sono state richieste. Grazie per averla chiesta.`
- **pt** Português: `Todos os exemplares já foram pedidos. Obrigado por ter pedido.`
- **nl** Nederlands: `Alle exemplaren zijn al aangevraagd. Bedankt voor uw aanvraag.`
- **pl** Polski: `Wszystkie egzemplarze są już zajęte. Dziękujemy za prośbę.`
- **ru** Русский: `Все экземпляры уже разобраны. Спасибо за заявку.`
- **tr** Türkçe: `Tüm kopyalar alındı. İsteğiniz için teşekkürler.`
- **ar** العربية: `طُلبت كل النسخ. شكرًا لطلبك.`
- **hi** हिन्दी: `सारी प्रतियाँ ली जा चुकी हैं। माँगने के लिए धन्यवाद।`
- **mr** मराठी: `सर्व प्रती घेतल्या गेल्या आहेत. विचारल्याबद्दल धन्यवाद.`
- **ja** 日本語: `献本はすべて申し込み済みです。ご関心をお寄せいただき、ありがとうございます。`
- **zh-Hans** 简体中文: `所有预发本都已被领取。感谢你的申请。`

### `arc.claim.err.blocked`

- **en** (source, Claude's): Beuk can't email this address. Someone using it asked for no more advance-copy email, so no code can be sent.
- **es** Español: `Beuk no puede escribir a esta dirección. Alguien que la usa pidió no recibir más correos de ejemplares anticipados, así que no se puede enviar ningún código.`
- **fr** Français: `Beuk ne peut pas écrire à cette adresse. Quelqu'un qui l'utilise a demandé à ne plus recevoir d'e-mails d'exemplaires en avant-première : aucun code ne peut donc être envoyé.`
- **de** Deutsch: `Beuk kann an diese Adresse keine E-Mails senden. Jemand, der sie nutzt, wollte keine E-Mails zu Vorab-Exemplaren mehr erhalten, daher kann kein Code gesendet werden.`
- **it** Italiano: `Beuk non può scrivere a questo indirizzo. Qualcuno che lo usa ha chiesto di non ricevere più email sulle copie in anteprima, quindi non si può inviare nessun codice.`
- **pt** Português: `O Beuk não pode enviar e-mails para este endereço. Alguém que o usa pediu para não receber mais e-mails de exemplares antecipados, por isso não é possível enviar nenhum código.`
- **nl** Nederlands: `Beuk kan dit adres niet mailen. Iemand die het gebruikt, heeft gevraagd geen e-mail over voorpublicatie-exemplaren meer te sturen, dus er kan geen code worden verstuurd.`
- **pl** Polski: `Beuk nie może wysyłać e-maili na ten adres. Ktoś, kto go używa, poprosił o brak kolejnych e-maili w sprawie egzemplarzy przedpremierowych, więc nie można wysłać kodu.`
- **ru** Русский: `Beuk не может писать на этот адрес. Кто-то, кто им пользуется, попросил больше не присылать письма о сигнальных экземплярах, поэтому код отправить нельзя.`
- **tr** Türkçe: `Beuk bu adrese e-posta gönderemiyor. Bu adresi kullanan biri artık ön okuma kopyası e-postası istemediğini bildirdi, bu yüzden kod gönderilemez.`
- **ar** العربية: `لا يستطيع Beuk مراسلة هذا العنوان. طلب شخص يستخدمه ألّا تصله رسائل النسخ المسبقة بعد الآن، لذا لا يمكن إرسال رمز.`
- **hi** हिन्दी: `Beuk इस पते पर ईमेल नहीं भेज सकता। इसे इस्तेमाल करने वाले किसी व्यक्ति ने रिलीज़ से पहले की प्रतियों वाले ईमेल बंद करने को कहा है, इसलिए कोई कोड नहीं भेजा जा सकता।`
- **mr** मराठी: `Beuk या पत्त्यावर ईमेल पाठवू शकत नाही. हा पत्ता वापरणाऱ्या कोणीतरी प्रकाशनापूर्वीच्या प्रतींचे आणखी ईमेल नकोत असे सांगितले आहे, त्यामुळे कोड पाठवता येत नाही.`
- **ja** 日本語: `Beukはこのアドレスにメールを送れません。このアドレスを使う方から献本に関するメールの停止を希望されているため、コードを送れません。`
- **zh-Hans** 简体中文: `Beuk 无法给这个地址发邮件。使用这个地址的人已要求不再接收预发本邮件，因此无法发送验证码。`

### `arc.claim.err.mailOff`

- **en** (source, Claude's): Beuk can't send advance-copy email right now, so no claim was taken. Please try again later.
- **es** Español: `Ahora mismo Beuk no puede enviar correos de ejemplares anticipados, así que no se ha registrado ninguna solicitud. Vuelve a intentarlo más tarde.`
- **fr** Français: `Beuk ne peut pas envoyer d'e-mails d'exemplaires en avant-première pour le moment : aucune demande n'a donc été enregistrée. Veuillez réessayer plus tard.`
- **de** Deutsch: `Beuk kann gerade keine E-Mails zu Vorab-Exemplaren senden, daher wurde keine Anfrage aufgenommen. Bitte versuchen Sie es später noch einmal.`
- **it** Italiano: `Al momento Beuk non può inviare email sulle copie in anteprima, quindi nessuna richiesta è stata registrata. Riprova più tardi.`
- **pt** Português: `Neste momento, o Beuk não consegue enviar e-mails de exemplares antecipados, por isso nenhum pedido foi registado. Tente novamente mais tarde.`
- **nl** Nederlands: `Beuk kan op dit moment geen e-mail over voorpublicatie-exemplaren versturen, dus er is geen aanvraag opgenomen. Probeer het later opnieuw.`
- **pl** Polski: `Beuk nie może teraz wysyłać e-maili w sprawie egzemplarzy przedpremierowych, więc prośba nie została przyjęta. Spróbuj ponownie później.`
- **ru** Русский: `Сейчас Beuk не может отправлять письма о сигнальных экземплярах, поэтому заявка не принята. Попробуйте позже.`
- **tr** Türkçe: `Beuk şu anda ön okuma kopyası e-postası gönderemiyor, bu yüzden istek alınmadı. Lütfen daha sonra tekrar deneyin.`
- **ar** العربية: `لا يستطيع Beuk إرسال رسائل النسخ المسبقة الآن، لذا لم يُسجَّل أي طلب. حاول مرة أخرى لاحقًا.`
- **hi** हिन्दी: `Beuk अभी रिलीज़ से पहले की प्रतियों वाले ईमेल नहीं भेज सकता, इसलिए कोई अनुरोध नहीं लिया गया। कृपया बाद में फिर कोशिश करें।`
- **mr** मराठी: `Beuk सध्या प्रकाशनापूर्वीच्या प्रतींचे ईमेल पाठवू शकत नाही, त्यामुळे कोणतीही विनंती घेतली गेली नाही. कृपया नंतर पुन्हा प्रयत्न करा.`
- **ja** 日本語: `現在Beukは献本に関するメールを送れないため、お申し込みは受け付けられませんでした。しばらくしてからもう一度お試しください。`
- **zh-Hans** 简体中文: `Beuk 现在无法发送预发本邮件，因此没有接收任何申请。请稍后再试。`

### `arc.claim.err.busy`

- **en** (source, Claude's): Too many tries for now. Please wait a while, then try again.
- **es** Español: `Demasiados intentos por ahora. Espera un rato y vuelve a intentarlo.`
- **fr** Français: `Trop de tentatives pour le moment. Patientez un peu, puis réessayez.`
- **de** Deutsch: `Zu viele Versuche für den Moment. Bitte warten Sie eine Weile und versuchen Sie es dann erneut.`
- **it** Italiano: `Troppi tentativi per ora. Aspetta un po', poi riprova.`
- **pt** Português: `Demasiadas tentativas por agora. Aguarde um pouco e tente novamente.`
- **nl** Nederlands: `Te veel pogingen voor nu. Wacht even en probeer het dan opnieuw.`
- **pl** Polski: `Na razie za dużo prób. Odczekaj chwilę i spróbuj ponownie.`
- **ru** Русский: `Слишком много попыток. Подождите немного и попробуйте снова.`
- **tr** Türkçe: `Şimdilik çok fazla deneme yapıldı. Lütfen biraz bekleyip tekrar deneyin.`
- **ar** العربية: `محاولات كثيرة جدًا حاليًا. انتظر قليلًا ثم حاول مرة أخرى.`
- **hi** हिन्दी: `अभी बहुत ज़्यादा कोशिशें हो गईं। कृपया थोड़ी देर रुकें, फिर कोशिश करें।`
- **mr** मराठी: `सध्या खूप प्रयत्न झाले आहेत. कृपया थोडा वेळ थांबा, मग पुन्हा प्रयत्न करा.`
- **ja** 日本語: `試行回数が多すぎます。しばらく待ってから、もう一度お試しください。`
- **zh-Hans** 简体中文: `尝试次数太多。请稍等一会儿再试。`

### `arc.claim.err.mailFailed`

- **en** (source, Claude's): Beuk couldn't send the code just now. Please try again later.
- **es** Español: `Beuk no ha podido enviar el código ahora mismo. Vuelve a intentarlo más tarde.`
- **fr** Français: `Beuk n'a pas pu envoyer le code pour le moment. Veuillez réessayer plus tard.`
- **de** Deutsch: `Beuk konnte den Code gerade nicht senden. Bitte versuchen Sie es später noch einmal.`
- **it** Italiano: `Beuk non è riuscito a inviare il codice in questo momento. Riprova più tardi.`
- **pt** Português: `O Beuk não conseguiu enviar o código neste momento. Tente novamente mais tarde.`
- **nl** Nederlands: `Beuk kon de code nu niet versturen. Probeer het later opnieuw.`
- **pl** Polski: `Beuk nie mógł teraz wysłać kodu. Spróbuj ponownie później.`
- **ru** Русский: `Beuk не удалось отправить код. Попробуйте позже.`
- **tr** Türkçe: `Beuk kodu şu anda gönderemedi. Lütfen daha sonra tekrar deneyin.`
- **ar** العربية: `تعذّر على Beuk إرسال الرمز الآن. حاول مرة أخرى لاحقًا.`
- **hi** हिन्दी: `Beuk अभी कोड नहीं भेज पाया। कृपया बाद में फिर कोशिश करें।`
- **mr** मराठी: `Beuk ला आत्ता कोड पाठवता आला नाही. कृपया नंतर पुन्हा प्रयत्न करा.`
- **ja** 日本語: `Beukはいまコードを送信できませんでした。しばらくしてからもう一度お試しください。`
- **zh-Hans** 简体中文: `Beuk 刚才没能发送验证码。请稍后再试。`

### `arc.claim.err.signupsBusy`

- **en** (source, Claude's): Sign-ups are busy right now. Please try again later.
- **es** Español: `Ahora mismo hay muchas inscripciones. Vuelve a intentarlo más tarde.`
- **fr** Français: `Les inscriptions sont saturées pour le moment. Veuillez réessayer plus tard.`
- **de** Deutsch: `Bei der Anmeldung ist gerade viel los. Bitte versuchen Sie es später noch einmal.`
- **it** Italiano: `Le iscrizioni sono molto affollate in questo momento. Riprova più tardi.`
- **pt** Português: `As inscrições estão muito concorridas neste momento. Tente novamente mais tarde.`
- **nl** Nederlands: `Het is nu erg druk met aanmeldingen. Probeer het later opnieuw.`
- **pl** Polski: `Zapisy są teraz przeciążone. Spróbuj ponownie później.`
- **ru** Русский: `Запись сейчас перегружена. Попробуйте позже.`
- **tr** Türkçe: `Kayıtlar şu anda çok yoğun. Lütfen daha sonra tekrar deneyin.`
- **ar** العربية: `التسجيل مزدحم الآن. حاول مرة أخرى لاحقًا.`
- **hi** हिन्दी: `अभी साइन अप पर बहुत भीड़ है। कृपया बाद में फिर कोशिश करें।`
- **mr** मराठी: `सध्या नोंदणीसाठी खूप गर्दी आहे. कृपया नंतर पुन्हा प्रयत्न करा.`
- **ja** 日本語: `現在、申し込みが混み合っています。しばらくしてからもう一度お試しください。`
- **zh-Hans** 简体中文: `现在报名的人太多。请稍后再试。`

### `arc.claim.err.badName`

- **en** (source, Claude's): Please write your name, in at most 60 characters.
- **es** Español: `Escribe tu nombre, con 60 caracteres como máximo.`
- **fr** Français: `Veuillez écrire votre nom, en 60 caractères au maximum.`
- **de** Deutsch: `Bitte geben Sie Ihren Namen ein, mit höchstens 60 Zeichen.`
- **it** Italiano: `Scrivi il tuo nome, al massimo 60 caratteri.`
- **pt** Português: `Escreva o seu nome, com 60 caracteres no máximo.`
- **nl** Nederlands: `Vul uw naam in, met hooguit 60 tekens.`
- **pl** Polski: `Wpisz swoje imię, maksymalnie 60 znaków.`
- **ru** Русский: `Напишите своё имя, не длиннее 60 символов.`
- **tr** Türkçe: `Lütfen adınızı en fazla 60 karakterle yazın.`
- **ar** العربية: `اكتب اسمك، في 60 حرفًا على الأكثر.`
- **hi** हिन्दी: `कृपया अपना नाम लिखें, ज़्यादा से ज़्यादा 60 अक्षरों में।`
- **mr** मराठी: `कृपया तुमचे नाव लिहा, जास्तीत जास्त 60 अक्षरांत.`
- **ja** 日本語: `お名前を60文字以内で入力してください。`
- **zh-Hans** 简体中文: `请填写你的名字，最多 60 个字符。`

### `arc.claim.err.badEmail`

- **en** (source, Claude's): Please check your email address.
- **es** Español: `Revisa tu dirección de correo.`
- **fr** Français: `Veuillez vérifier votre adresse e-mail.`
- **de** Deutsch: `Bitte prüfen Sie Ihre E-Mail-Adresse.`
- **it** Italiano: `Controlla il tuo indirizzo email.`
- **pt** Português: `Verifique o seu endereço de e-mail.`
- **nl** Nederlands: `Controleer uw e-mailadres.`
- **pl** Polski: `Sprawdź swój adres e-mail.`
- **ru** Русский: `Проверьте адрес электронной почты.`
- **tr** Türkçe: `Lütfen e-posta adresinizi kontrol edin.`
- **ar** العربية: `تحقّق من عنوان بريدك الإلكتروني.`
- **hi** हिन्दी: `कृपया अपना ईमेल पता जाँचें।`
- **mr** मराठी: `कृपया तुमचा ईमेल पत्ता तपासा.`
- **ja** 日本語: `メールアドレスをご確認ください。`
- **zh-Hans** 简体中文: `请检查你的邮箱地址。`

### `arc.claim.err.badProfile`

- **en** (source, Claude's): Please add a link to your Goodreads or Amazon profile, starting with https://.
- **es** Español: `Añade un enlace a tu perfil de Goodreads o Amazon que empiece por https://.`
- **fr** Français: `Veuillez ajouter un lien vers votre profil Goodreads ou Amazon, commençant par https://.`
- **de** Deutsch: `Bitte fügen Sie einen Link zu Ihrem Goodreads- oder Amazon-Profil hinzu, der mit https:// beginnt.`
- **it** Italiano: `Aggiungi un link al tuo profilo Goodreads o Amazon che inizi con https://.`
- **pt** Português: `Adicione um link para o seu perfil no Goodreads ou na Amazon que comece por https://.`
- **nl** Nederlands: `Voeg een link naar uw Goodreads- of Amazon-profiel toe die begint met https://.`
- **pl** Polski: `Dodaj link do swojego profilu w Goodreads lub Amazon, zaczynający się od https://.`
- **ru** Русский: `Добавьте ссылку на свой профиль в Goodreads или Amazon, начинающуюся с https://.`
- **tr** Türkçe: `Lütfen https:// ile başlayan bir Goodreads veya Amazon profil bağlantısı ekleyin.`
- **ar** العربية: `أضف رابطًا لملفك الشخصي على Goodreads أو Amazon يبدأ بـ https://.`
- **hi** हिन्दी: `कृपया अपनी Goodreads या Amazon प्रोफ़ाइल का लिंक जोड़ें, जो https:// से शुरू हो।`
- **mr** मराठी: `कृपया तुमच्या Goodreads किंवा Amazon प्रोफाइलची लिंक जोडा, जी https:// ने सुरू होते.`
- **ja** 日本語: `https:// で始まる、GoodreadsまたはAmazonのプロフィールのリンクを追加してください。`
- **zh-Hans** 简体中文: `请添加你的 Goodreads 或 Amazon 个人主页链接，以 https:// 开头。`

### `arc.claim.err.answered`

- **en** (source, Claude's): {author} has already answered a request from this address.
- **es** Español: `{author} ya ha respondido a una solicitud de esta dirección.`
- **fr** Français: `{author} a déjà répondu à une demande venant de cette adresse.`
- **de** Deutsch: `Eine Anfrage von dieser Adresse wurde von {author} bereits beantwortet.`
- **it** Italiano: `{author} ha già risposto a una richiesta da questo indirizzo.`
- **pt** Português: `{author} já respondeu a um pedido deste endereço.`
- **nl** Nederlands: `{author} heeft al gereageerd op een aanvraag van dit adres.`
- **pl** Polski: `{author} — prośba z tego adresu została już rozpatrzona.`
- **ru** Русский: `{author}: на заявку с этого адреса уже дан ответ.`
- **tr** Türkçe: `{author} bu adresten gelen bir isteği zaten yanıtladı.`
- **ar** العربية: `سبق الردّ من {author} على طلب من هذا العنوان.`
- **hi** हिन्दी: `इस पते से आए एक अनुरोध का जवाब {author} की ओर से पहले ही दिया जा चुका है।`
- **mr** मराठी: `{author} यांनी या पत्त्यावरून आलेल्या एका विनंतीला आधीच उत्तर दिले आहे.`
- **ja** 日本語: `このアドレスからのお申し込みには、{author}がすでにお返事しています。`
- **zh-Hans** 简体中文: `{author} 已经答复过来自这个地址的申请。`

### `arc.code.title`

- **en** (source, Claude's): Enter your code
- **es** Español: `Escribe tu código`
- **fr** Français: `Saisissez votre code`
- **de** Deutsch: `Code eingeben`
- **it** Italiano: `Inserisci il tuo codice`
- **pt** Português: `Introduza o seu código`
- **nl** Nederlands: `Vul uw code in`
- **pl** Polski: `Wpisz kod`
- **ru** Русский: `Введите код`
- **tr** Türkçe: `Kodunuzu girin`
- **ar** العربية: `أدخل رمزك`
- **hi** हिन्दी: `अपना कोड डालें`
- **mr** मराठी: `तुमचा कोड टाका`
- **ja** 日本語: `確認コードを入力`
- **zh-Hans** 简体中文: `输入验证码`

### `arc.code.sentTo`

- **en** (source, Claude's): Beuk sent a 6-digit code to {email}. It works for {minutes} minutes.
- **es** Español: `Beuk ha enviado un código de 6 dígitos a {email}. Sirve durante {minutes} minutos.`
- **fr** Français: `Beuk a envoyé un code à 6 chiffres à {email}. Il est valable {minutes} minutes.`
- **de** Deutsch: `Beuk hat einen 6-stelligen Code an {email} gesendet. Er gilt {minutes} Minuten.`
- **it** Italiano: `Beuk ha inviato un codice di 6 cifre a {email}. Vale per {minutes} minuti.`
- **pt** Português: `O Beuk enviou um código de 6 dígitos para {email}. É válido durante {minutes} minutos.`
- **nl** Nederlands: `Beuk heeft een code van 6 cijfers naar {email} gestuurd. Hij werkt {minutes} minuten.`
- **pl** Polski: `Beuk wysłał 6-cyfrowy kod na adres {email}. Jest ważny przez {minutes} min.`
- **ru** Русский: `Beuk отправил 6-значный код на {email}. Он действует {minutes} мин.`
- **tr** Türkçe: `Beuk, {email} adresine 6 haneli bir kod gönderdi. Kod {minutes} dakika geçerli.`
- **ar** العربية: `أرسل Beuk رمزًا من 6 أرقام إلى {email}. يعمل الرمز لمدة {minutes} دقيقة.`
- **hi** हिन्दी: `Beuk ने {email} पर 6 अंकों का कोड भेजा है। यह {minutes} मिनट तक काम करेगा।`
- **mr** मराठी: `Beuk ने {email} वर 6 अंकी कोड पाठवला आहे. तो {minutes} मिनिटे चालेल.`
- **ja** 日本語: `Beukが{email}に6桁のコードを送信しました。コードは{minutes}分間有効です。`
- **zh-Hans** 简体中文: `Beuk 已向 {email} 发送了一个 6 位数验证码，{minutes} 分钟内有效。`

### `arc.code.sentAny`

- **en** (source, Claude's): Beuk sent a 6-digit code to the address you gave. It works for {minutes} minutes.
- **es** Español: `Beuk ha enviado un código de 6 dígitos a la dirección que diste. Sirve durante {minutes} minutos.`
- **fr** Français: `Beuk a envoyé un code à 6 chiffres à l'adresse que vous avez indiquée. Il est valable {minutes} minutes.`
- **de** Deutsch: `Beuk hat einen 6-stelligen Code an die angegebene Adresse gesendet. Er gilt {minutes} Minuten.`
- **it** Italiano: `Beuk ha inviato un codice di 6 cifre all'indirizzo che hai indicato. Vale per {minutes} minuti.`
- **pt** Português: `O Beuk enviou um código de 6 dígitos para o endereço que indicou. É válido durante {minutes} minutos.`
- **nl** Nederlands: `Beuk heeft een code van 6 cijfers naar het opgegeven adres gestuurd. Hij werkt {minutes} minuten.`
- **pl** Polski: `Beuk wysłał 6-cyfrowy kod na podany adres. Jest ważny przez {minutes} min.`
- **ru** Русский: `Beuk отправил 6-значный код на указанный адрес. Он действует {minutes} мин.`
- **tr** Türkçe: `Beuk, verdiğiniz adrese 6 haneli bir kod gönderdi. Kod {minutes} dakika geçerli.`
- **ar** العربية: `أرسل Beuk رمزًا من 6 أرقام إلى العنوان الذي أدخلته. يعمل الرمز لمدة {minutes} دقيقة.`
- **hi** हिन्दी: `Beuk ने आपके दिए पते पर 6 अंकों का कोड भेजा है। यह {minutes} मिनट तक काम करेगा।`
- **mr** मराठी: `Beuk ने तुम्ही दिलेल्या पत्त्यावर 6 अंकी कोड पाठवला आहे. तो {minutes} मिनिटे चालेल.`
- **ja** 日本語: `Beukが入力されたアドレスに6桁のコードを送信しました。コードは{minutes}分間有効です。`
- **zh-Hans** 简体中文: `Beuk 已向你填写的地址发送了一个 6 位数验证码，{minutes} 分钟内有效。`

### `arc.code.label`

- **en** (source, Claude's): Your code
- **es** Español: `Tu código`
- **fr** Français: `Votre code`
- **de** Deutsch: `Ihr Code`
- **it** Italiano: `Il tuo codice`
- **pt** Português: `O seu código`
- **nl** Nederlands: `Uw code`
- **pl** Polski: `Twój kod`
- **ru** Русский: `Ваш код`
- **tr** Türkçe: `Kodunuz`
- **ar** العربية: `رمزك`
- **hi** हिन्दी: `आपका कोड`
- **mr** मराठी: `तुमचा कोड`
- **ja** 日本語: `確認コード`
- **zh-Hans** 简体中文: `验证码`

### `arc.code.submit`

- **en** (source, Claude's): Confirm
- **es** Español: `Confirmar`
- **fr** Français: `Confirmer`
- **de** Deutsch: `Bestätigen`
- **it** Italiano: `Conferma`
- **pt** Português: `Confirmar`
- **nl** Nederlands: `Bevestigen`
- **pl** Polski: `Potwierdź`
- **ru** Русский: `Подтвердить`
- **tr** Türkçe: `Onayla`
- **ar** العربية: `تأكيد`
- **hi** हिन्दी: `पक्का करें`
- **mr** मराठी: `निश्चित करा`
- **ja** 日本語: `確認する`
- **zh-Hans** 简体中文: `确认`

### `arc.code.again`

- **en** (source, Claude's): Ask for a new code
- **es** Español: `Pedir un código nuevo`
- **fr** Français: `Demander un nouveau code`
- **de** Deutsch: `Neuen Code anfordern`
- **it** Italiano: `Chiedi un nuovo codice`
- **pt** Português: `Pedir um novo código`
- **nl** Nederlands: `Een nieuwe code aanvragen`
- **pl** Polski: `Poproś o nowy kod`
- **ru** Русский: `Запросить новый код`
- **tr** Türkçe: `Yeni kod iste`
- **ar** العربية: `اطلب رمزًا جديدًا`
- **hi** हिन्दी: `नया कोड माँगें`
- **mr** मराठी: `नवीन कोड मागवा`
- **ja** 日本語: `新しいコードを申請する`
- **zh-Hans** 简体中文: `重新获取验证码`

### `arc.code.err.wrong`

- **en** (source, Claude's): That code doesn't match. Please check it and try again.
- **es** Español: `Ese código no coincide. Revísalo y vuelve a intentarlo.`
- **fr** Français: `Ce code ne correspond pas. Vérifiez-le et réessayez.`
- **de** Deutsch: `Dieser Code stimmt nicht. Bitte prüfen Sie ihn und versuchen Sie es erneut.`
- **it** Italiano: `Questo codice non corrisponde. Controllalo e riprova.`
- **pt** Português: `Esse código não corresponde. Verifique-o e tente novamente.`
- **nl** Nederlands: `Die code klopt niet. Controleer hem en probeer het opnieuw.`
- **pl** Polski: `Ten kod się nie zgadza. Sprawdź go i spróbuj ponownie.`
- **ru** Русский: `Код не подходит. Проверьте его и попробуйте снова.`
- **tr** Türkçe: `Bu kod eşleşmiyor. Lütfen kontrol edip tekrar deneyin.`
- **ar** العربية: `هذا الرمز غير مطابق. تحقّق منه وحاول مرة أخرى.`
- **hi** हिन्दी: `यह कोड मेल नहीं खाता। कृपया जाँचकर फिर कोशिश करें।`
- **mr** मराठी: `हा कोड जुळत नाही. कृपया तपासून पुन्हा प्रयत्न करा.`
- **ja** 日本語: `コードが一致しません。確認して、もう一度お試しください。`
- **zh-Hans** 简体中文: `验证码不正确。请检查后重试。`

### `arc.code.err.expired`

- **en** (source, Claude's): This code has run out, or was tried too many times. Ask for a new one.
- **es** Español: `Este código ha caducado o se ha probado demasiadas veces. Pide uno nuevo.`
- **fr** Français: `Ce code a expiré, ou a été essayé trop de fois. Demandez-en un nouveau.`
- **de** Deutsch: `Dieser Code ist abgelaufen oder wurde zu oft versucht. Fordern Sie einen neuen an.`
- **it** Italiano: `Questo codice è scaduto, o è stato provato troppe volte. Chiedine uno nuovo.`
- **pt** Português: `Este código expirou ou foi tentado vezes demais. Peça um novo.`
- **nl** Nederlands: `Deze code is verlopen of te vaak geprobeerd. Vraag een nieuwe aan.`
- **pl** Polski: `Ten kod wygasł albo był wpisywany zbyt wiele razy. Poproś o nowy.`
- **ru** Русский: `Срок действия кода истёк, или его вводили слишком много раз. Запросите новый.`
- **tr** Türkçe: `Bu kodun süresi doldu ya da çok fazla denendi. Yeni bir kod isteyin.`
- **ar** العربية: `انتهت صلاحية هذا الرمز، أو جُرّب مرات كثيرة جدًا. اطلب رمزًا جديدًا.`
- **hi** हिन्दी: `इस कोड का समय खत्म हो गया, या इसे बहुत बार आज़माया गया। नया कोड माँगें।`
- **mr** मराठी: `या कोडची मुदत संपली आहे, किंवा तो खूप वेळा वापरून पाहिला गेला. नवीन कोड मागवा.`
- **ja** 日本語: `このコードは有効期限が切れたか、試行回数が多すぎました。新しいコードを申請してください。`
- **zh-Hans** 简体中文: `这个验证码已过期，或尝试次数过多。请重新获取。`

### `arc.code.err.unknown`

- **en** (source, Claude's): This code is no longer valid. Ask for a new one.
- **es** Español: `Este código ya no es válido. Pide uno nuevo.`
- **fr** Français: `Ce code n'est plus valable. Demandez-en un nouveau.`
- **de** Deutsch: `Dieser Code ist nicht mehr gültig. Fordern Sie einen neuen an.`
- **it** Italiano: `Questo codice non è più valido. Chiedine uno nuovo.`
- **pt** Português: `Este código já não é válido. Peça um novo.`
- **nl** Nederlands: `Deze code is niet meer geldig. Vraag een nieuwe aan.`
- **pl** Polski: `Ten kod nie jest już ważny. Poproś o nowy.`
- **ru** Русский: `Этот код больше не действует. Запросите новый.`
- **tr** Türkçe: `Bu kod artık geçerli değil. Yeni bir kod isteyin.`
- **ar** العربية: `لم يعد هذا الرمز صالحًا. اطلب رمزًا جديدًا.`
- **hi** हिन्दी: `यह कोड अब मान्य नहीं है। नया कोड माँगें।`
- **mr** मराठी: `हा कोड आता वैध नाही. नवीन कोड मागवा.`
- **ja** 日本語: `このコードは無効になりました。新しいコードを申請してください。`
- **zh-Hans** 简体中文: `这个验证码已失效。请重新获取。`

### `arc.wait.title`

- **en** (source, Claude's): Your request is with {author}
- **es** Español: `Tu solicitud está en manos de {author}`
- **fr** Français: `Votre demande est transmise à {author}`
- **de** Deutsch: `Ihre Anfrage liegt bei {author}`
- **it** Italiano: `La tua richiesta è nelle mani di {author}`
- **pt** Português: `O seu pedido está com {author}`
- **nl** Nederlands: `Uw aanvraag ligt bij {author}`
- **pl** Polski: `Twoja prośba czeka, aż odpowie {author}`
- **ru** Русский: `{author}: ваша заявка на рассмотрении`
- **tr** Türkçe: `İsteğiniz yanıt bekliyor: {author}`
- **ar** العربية: `طلبك الآن لدى {author}`
- **hi** हिन्दी: `आपका अनुरोध {author} के पास है`
- **mr** मराठी: `तुमची विनंती {author} यांच्याकडे आहे`
- **ja** 日本語: `お申し込みは{author}が確認中です`
- **zh-Hans** 简体中文: `你的申请正在等待 {author} 处理`

### `arc.wait.lead`

- **en** (source, Claude's): Thank you, {name}. Your address is confirmed.
- **es** Español: `Gracias, {name}. Tu dirección está confirmada.`
- **fr** Français: `Merci, {name}. Votre adresse est confirmée.`
- **de** Deutsch: `Danke, {name}. Ihre Adresse ist bestätigt.`
- **it** Italiano: `Grazie, {name}. Il tuo indirizzo è confermato.`
- **pt** Português: `Obrigado, {name}. O seu endereço está confirmado.`
- **nl** Nederlands: `Bedankt, {name}. Uw adres is bevestigd.`
- **pl** Polski: `Dziękujemy, {name}. Twój adres jest potwierdzony.`
- **ru** Русский: `Спасибо, {name}. Ваш адрес подтверждён.`
- **tr** Türkçe: `Teşekkürler, {name}. Adresiniz doğrulandı.`
- **ar** العربية: `شكرًا، {name}. تم تأكيد عنوانك.`
- **hi** हिन्दी: `धन्यवाद, {name}। आपका पता पक्का हो गया है।`
- **mr** मराठी: `धन्यवाद, {name}. तुमचा पत्ता निश्चित झाला आहे.`
- **ja** 日本語: `{name}さん、ありがとうございます。アドレスの確認が完了しました。`
- **zh-Hans** 简体中文: `谢谢你，{name}。你的邮箱地址已确认。`

### `arc.wait.body`

- **en** (source, Claude's): {author} looks at each request. You will get one more email when they decide.
- **es** Español: `{author} revisa cada solicitud. Recibirás un correo más cuando haya una decisión.`
- **fr** Français: `{author} examine chaque demande. Vous recevrez un e-mail de plus une fois la décision prise.`
- **de** Deutsch: `Jede Anfrage wird von {author} geprüft. Sie erhalten noch eine E-Mail, sobald die Entscheidung gefallen ist.`
- **it** Italiano: `{author} esamina ogni richiesta. Riceverai un'altra email quando ci sarà una decisione.`
- **pt** Português: `{author} analisa cada pedido. Receberá mais um e-mail quando houver uma decisão.`
- **nl** Nederlands: `{author} bekijkt elke aanvraag. U krijgt nog één e-mail zodra er een besluit is.`
- **pl** Polski: `{author} przegląda każdą prośbę. Gdy zapadnie decyzja, dostaniesz jeszcze jeden e-mail.`
- **ru** Русский: `{author} рассматривает каждую заявку. Когда решение будет принято, вы получите ещё одно письмо.`
- **tr** Türkçe: `{author} her isteği inceler. Karar verildiğinde bir e-posta daha alacaksınız.`
- **ar** العربية: `تُراجَع الطلبات واحدًا واحدًا لدى {author}. ستصلك رسالة أخرى عند اتخاذ القرار.`
- **hi** हिन्दी: `हर अनुरोध पर फ़ैसला {author} का होता है। फ़ैसला होने पर आपको एक और ईमेल मिलेगा।`
- **mr** मराठी: `{author} प्रत्येक विनंती पाहतात. त्यांनी निर्णय घेतल्यावर तुम्हाला आणखी एक ईमेल येईल.`
- **ja** 日本語: `{author}がお申し込みを一件ずつ確認します。結果が決まりしだい、もう一通メールをお送りします。`
- **zh-Hans** 简体中文: `{author} 会逐一查看每份申请。有结果时，你会再收到一封邮件。`

### `arc.copy.title`

- **en** (source, fixed by the plan/spec): {title} — your advance copy
- **es** Español: `{title} — tu ejemplar anticipado`
- **fr** Français: `{title} — votre exemplaire en avant-première`
- **de** Deutsch: `{title} — Ihr Vorab-Exemplar`
- **it** Italiano: `{title} — la tua copia in anteprima`
- **pt** Português: `{title} — o seu exemplar antecipado`
- **nl** Nederlands: `{title} — uw voorpublicatie-exemplaar`
- **pl** Polski: `„{title}” — Twój egzemplarz przedpremierowy`
- **ru** Русский: `«{title}» — ваш сигнальный экземпляр`
- **tr** Türkçe: `{title} — ön okuma kopyanız`
- **ar** العربية: `{title} — نسختك المسبقة`
- **hi** हिन्दी: `{title} — आपकी रिलीज़ से पहले की प्रति`
- **mr** मराठी: `{title} — तुमची प्रकाशनापूर्वीची प्रत`
- **ja** 日本語: `『{title}』 — あなた専用の献本`
- **zh-Hans** 简体中文: `《{title}》——你的预发本`

### `arc.copy.for`

- **en** (source, fixed by the plan/spec): Prepared for {name}
- **es** Español: `Preparado para {name}`
- **fr** Français: `Préparé pour {name}`
- **de** Deutsch: `Erstellt für {name}`
- **it** Italiano: `Preparata per {name}`
- **pt** Português: `Preparado para {name}`
- **nl** Nederlands: `Gemaakt voor {name}`
- **pl** Polski: `Przygotowany dla: {name}`
- **ru** Русский: `Подготовлен для: {name}`
- **tr** Türkçe: `Hazırlandığı kişi: {name}`
- **ar** العربية: `أُعدّت من أجل {name}`
- **hi** हिन्दी: `{name} के लिए तैयार की गई`
- **mr** मराठी: `{name} यांच्यासाठी तयार केलेली`
- **ja** 日本語: `{name}さん用に作成`
- **zh-Hans** 简体中文: `为 {name} 准备`

### `arc.copy.download`

- **en** (source, fixed by the plan/spec): Download EPUB
- **es** Español: `Descargar EPUB`
- **fr** Français: `Télécharger l'EPUB`
- **de** Deutsch: `EPUB herunterladen`
- **it** Italiano: `Scarica l'EPUB`
- **pt** Português: `Transferir EPUB`
- **nl** Nederlands: `EPUB downloaden`
- **pl** Polski: `Pobierz EPUB`
- **ru** Русский: `Скачать EPUB`
- **tr** Türkçe: `EPUB'u indir`
- **ar** العربية: `تنزيل EPUB`
- **hi** हिन्दी: `EPUB डाउनलोड करें`
- **mr** मराठी: `EPUB डाउनलोड करा`
- **ja** 日本語: `EPUBをダウンロード`
- **zh-Hans** 简体中文: `下载 EPUB`

### `arc.copy.read`

- **en** (source, fixed by the plan/spec): Read in your browser
- **es** Español: `Leer en el navegador`
- **fr** Français: `Lire dans votre navigateur`
- **de** Deutsch: `Im Browser lesen`
- **it** Italiano: `Leggi nel browser`
- **pt** Português: `Ler no navegador`
- **nl** Nederlands: `Lezen in uw browser`
- **pl** Polski: `Czytaj w przeglądarce`
- **ru** Русский: `Читать в браузере`
- **tr** Türkçe: `Tarayıcıda oku`
- **ar** العربية: `اقرأ في المتصفح`
- **hi** हिन्दी: `ब्राउज़र में पढ़ें`
- **mr** मराठी: `ब्राउझरमध्ये वाचा`
- **ja** 日本語: `ブラウザで読む`
- **zh-Hans** 简体中文: `在浏览器中阅读`

### `arc.copy.stampNote`

- **en** (source, Claude's): Your copy shows your name and email on its copyright page.
- **es** Español: `Tu ejemplar muestra tu nombre y tu correo en la página de derechos de autor.`
- **fr** Français: `Votre exemplaire porte votre nom et votre adresse e-mail sur sa page de copyright.`
- **de** Deutsch: `Ihr Exemplar zeigt Ihren Namen und Ihre E-Mail-Adresse auf der Copyright-Seite.`
- **it** Italiano: `La tua copia mostra il tuo nome e la tua email nella pagina del copyright.`
- **pt** Português: `O seu exemplar mostra o seu nome e o seu e-mail na página de direitos de autor.`
- **nl** Nederlands: `Uw exemplaar toont uw naam en e-mailadres op de copyrightpagina.`
- **pl** Polski: `Twój egzemplarz pokazuje Twoje imię i adres e-mail na stronie z prawami autorskimi.`
- **ru** Русский: `В вашем экземпляре на странице с авторскими правами указаны ваше имя и адрес почты.`
- **tr** Türkçe: `Kopyanızın telif hakkı sayfasında adınız ve e-posta adresiniz yer alır.`
- **ar** العربية: `تُظهر نسختك اسمك وبريدك الإلكتروني في صفحة حقوق النشر.`
- **hi** हिन्दी: `आपकी प्रति के कॉपीराइट पेज पर आपका नाम और ईमेल दिखता है।`
- **mr** मराठी: `तुमच्या प्रतीच्या कॉपीराइट पानावर तुमचे नाव आणि ईमेल दिसते.`
- **ja** 日本語: `献本の著作権ページには、お名前とメールアドレスが入っています。`
- **zh-Hans** 简体中文: `你的这一份在版权页上印有你的姓名和邮箱。`

### `arc.copy.keep`

- **en** (source, fixed by the plan/spec): Keep this page: it's your link to your copy.
- **es** Español: `Guarda esta página: es tu enlace a tu ejemplar.`
- **fr** Français: `Gardez cette page : c'est votre lien vers votre exemplaire.`
- **de** Deutsch: `Bewahren Sie diese Seite auf: Sie ist Ihr Link zu Ihrem Exemplar.`
- **it** Italiano: `Conserva questa pagina: è il tuo link alla tua copia.`
- **pt** Português: `Guarde esta página: é o seu link para o seu exemplar.`
- **nl** Nederlands: `Bewaar deze pagina: het is uw link naar uw exemplaar.`
- **pl** Polski: `Zachowaj tę stronę: to Twój link do Twojego egzemplarza.`
- **ru** Русский: `Сохраните эту страницу: это ваша ссылка на ваш экземпляр.`
- **tr** Türkçe: `Bu sayfayı saklayın: kopyanıza giden bağlantınız bu.`
- **ar** العربية: `احتفظ بهذه الصفحة: إنها رابطك إلى نسختك.`
- **hi** हिन्दी: `इस पेज को सँभालकर रखें: यही आपकी प्रति तक पहुँचने का लिंक है।`
- **mr** मराठी: `हे पान जपून ठेवा: तुमच्या प्रतीपर्यंत पोहोचण्याची तुमची लिंक हीच आहे.`
- **ja** 日本語: `このページを保存しておいてください。献本へのリンクはここです。`
- **zh-Hans** 简体中文: `请保存这个页面：它是你获取这本书的链接。`

### `arc.copy.goneTitle`

- **en** (source, Claude's): This copy is closed
- **es** Español: `Este ejemplar está cerrado`
- **fr** Français: `Cet exemplaire est fermé`
- **de** Deutsch: `Dieses Exemplar ist geschlossen`
- **it** Italiano: `Questa copia è chiusa`
- **pt** Português: `Este exemplar está fechado`
- **nl** Nederlands: `Dit exemplaar is gesloten`
- **pl** Polski: `Ten egzemplarz jest zamknięty`
- **ru** Русский: `Этот экземпляр закрыт`
- **tr** Türkçe: `Bu kopya kapatıldı`
- **ar** العربية: `هذه النسخة مغلقة`
- **hi** हिन्दी: `यह प्रति बंद है`
- **mr** मराठी: `ही प्रत बंद आहे`
- **ja** 日本語: `この献本は閉じられました`
- **zh-Hans** 简体中文: `这一份已关闭`

### `arc.copy.gone`

- **en** (source, Claude's): This advance copy is no longer available.
- **es** Español: `Este ejemplar anticipado ya no está disponible.`
- **fr** Français: `Cet exemplaire en avant-première n'est plus disponible.`
- **de** Deutsch: `Dieses Vorab-Exemplar ist nicht mehr verfügbar.`
- **it** Italiano: `Questa copia in anteprima non è più disponibile.`
- **pt** Português: `Este exemplar antecipado já não está disponível.`
- **nl** Nederlands: `Dit voorpublicatie-exemplaar is niet meer beschikbaar.`
- **pl** Polski: `Ten egzemplarz przedpremierowy nie jest już dostępny.`
- **ru** Русский: `Этот сигнальный экземпляр больше недоступен.`
- **tr** Türkçe: `Bu ön okuma kopyası artık kullanılamıyor.`
- **ar** العربية: `لم تعد هذه النسخة المسبقة متاحة.`
- **hi** हिन्दी: `यह रिलीज़ से पहले की प्रति अब उपलब्ध नहीं है।`
- **mr** मराठी: `ही प्रकाशनापूर्वीची प्रत आता उपलब्ध नाही.`
- **ja** 日本語: `この献本は利用できなくなりました。`
- **zh-Hans** 简体中文: `这本预发本已无法获取。`

### `arc.copy.err.limit`

- **en** (source, Claude's): This copy has been downloaded many times in the last hour. Please try again later.
- **es** Español: `Este ejemplar se ha descargado muchas veces en la última hora. Vuelve a intentarlo más tarde.`
- **fr** Français: `Cet exemplaire a été téléchargé de nombreuses fois au cours de la dernière heure. Veuillez réessayer plus tard.`
- **de** Deutsch: `Dieses Exemplar wurde in der letzten Stunde sehr oft heruntergeladen. Bitte versuchen Sie es später noch einmal.`
- **it** Italiano: `Questa copia è stata scaricata molte volte nell'ultima ora. Riprova più tardi.`
- **pt** Português: `Este exemplar foi transferido muitas vezes na última hora. Tente novamente mais tarde.`
- **nl** Nederlands: `Dit exemplaar is het afgelopen uur heel vaak gedownload. Probeer het later opnieuw.`
- **pl** Polski: `Ten egzemplarz był pobierany wiele razy w ciągu ostatniej godziny. Spróbuj ponownie później.`
- **ru** Русский: `За последний час этот экземпляр скачивали много раз. Попробуйте позже.`
- **tr** Türkçe: `Bu kopya son bir saatte çok kez indirildi. Lütfen daha sonra tekrar deneyin.`
- **ar** العربية: `نُزّلت هذه النسخة مرات كثيرة خلال الساعة الماضية. حاول مرة أخرى لاحقًا.`
- **hi** हिन्दी: `पिछले एक घंटे में यह प्रति कई बार डाउनलोड हुई है। कृपया बाद में फिर कोशिश करें।`
- **mr** मराठी: `गेल्या एका तासात ही प्रत अनेक वेळा डाउनलोड झाली आहे. कृपया नंतर पुन्हा प्रयत्न करा.`
- **ja** 日本語: `この献本は直近1時間にたくさんダウンロードされました。しばらくしてからもう一度お試しください。`
- **zh-Hans** 简体中文: `这一份在过去一小时内已被下载很多次。请稍后再试。`

### `arc.copy.err.busy`

- **en** (source, Claude's): Your copy is already being prepared. Please wait a few seconds, then try again.
- **es** Español: `Tu ejemplar ya se está preparando. Espera unos segundos y vuelve a intentarlo.`
- **fr** Français: `Votre exemplaire est déjà en cours de préparation. Patientez quelques secondes, puis réessayez.`
- **de** Deutsch: `Ihr Exemplar wird bereits vorbereitet. Bitte warten Sie ein paar Sekunden und versuchen Sie es dann erneut.`
- **it** Italiano: `La tua copia è già in preparazione. Aspetta qualche secondo, poi riprova.`
- **pt** Português: `O seu exemplar já está a ser preparado. Aguarde alguns segundos e tente novamente.`
- **nl** Nederlands: `Uw exemplaar wordt al klaargemaakt. Wacht een paar seconden en probeer het dan opnieuw.`
- **pl** Polski: `Twój egzemplarz jest już przygotowywany. Odczekaj kilka sekund i spróbuj ponownie.`
- **ru** Русский: `Ваш экземпляр уже готовится. Подождите несколько секунд и попробуйте снова.`
- **tr** Türkçe: `Kopyanız zaten hazırlanıyor. Lütfen birkaç saniye bekleyip tekrar deneyin.`
- **ar** العربية: `نسختك قيد التحضير بالفعل. انتظر بضع ثوانٍ ثم حاول مرة أخرى.`
- **hi** हिन्दी: `आपकी प्रति पहले से तैयार हो रही है। कृपया कुछ सेकंड रुकें, फिर कोशिश करें।`
- **mr** मराठी: `तुमची प्रत आधीच तयार होत आहे. कृपया काही सेकंद थांबा, मग पुन्हा प्रयत्न करा.`
- **ja** 日本語: `献本はすでに準備中です。数秒待ってから、もう一度お試しください。`
- **zh-Hans** 简体中文: `你的预发本正在准备中。请等几秒再试。`

### `arc.copy.err.serverBusy`

- **en** (source, Claude's): Beuk is busy preparing other copies. Please try again in a minute.
- **es** Español: `Beuk está ocupado preparando otros ejemplares. Vuelve a intentarlo dentro de un minuto.`
- **fr** Français: `Beuk est occupé à préparer d'autres exemplaires. Veuillez réessayer dans une minute.`
- **de** Deutsch: `Beuk bereitet gerade andere Exemplare vor. Bitte versuchen Sie es in einer Minute noch einmal.`
- **it** Italiano: `Beuk è impegnato a preparare altre copie. Riprova tra un minuto.`
- **pt** Português: `O Beuk está ocupado a preparar outros exemplares. Tente novamente daqui a um minuto.`
- **nl** Nederlands: `Beuk is bezig andere exemplaren klaar te maken. Probeer het over een minuut opnieuw.`
- **pl** Polski: `Beuk przygotowuje teraz inne egzemplarze. Spróbuj ponownie za minutę.`
- **ru** Русский: `Beuk занят подготовкой других экземпляров. Попробуйте через минуту.`
- **tr** Türkçe: `Beuk başka kopyaları hazırlamakla meşgul. Lütfen bir dakika sonra tekrar deneyin.`
- **ar** العربية: `Beuk مشغول بتحضير نسخ أخرى. حاول مرة أخرى بعد دقيقة.`
- **hi** हिन्दी: `Beuk अभी दूसरी प्रतियाँ तैयार करने में लगा है। कृपया एक मिनट बाद फिर कोशिश करें।`
- **mr** मराठी: `Beuk सध्या इतर प्रती तयार करण्यात व्यस्त आहे. कृपया एका मिनिटाने पुन्हा प्रयत्न करा.`
- **ja** 日本語: `Beukはほかの献本を準備中です。1分ほどしてからもう一度お試しください。`
- **zh-Hans** 简体中文: `Beuk 正忙着准备其他读者的预发本。请一分钟后再试。`

### `arc.copy.err.failed`

- **en** (source, Claude's): Beuk couldn't prepare your copy just now. Please try again later.
- **es** Español: `Beuk no ha podido preparar tu ejemplar ahora mismo. Vuelve a intentarlo más tarde.`
- **fr** Français: `Beuk n'a pas pu préparer votre exemplaire pour le moment. Veuillez réessayer plus tard.`
- **de** Deutsch: `Beuk konnte Ihr Exemplar gerade nicht vorbereiten. Bitte versuchen Sie es später noch einmal.`
- **it** Italiano: `Beuk non è riuscito a preparare la tua copia in questo momento. Riprova più tardi.`
- **pt** Português: `O Beuk não conseguiu preparar o seu exemplar neste momento. Tente novamente mais tarde.`
- **nl** Nederlands: `Beuk kon uw exemplaar nu niet klaarmaken. Probeer het later opnieuw.`
- **pl** Polski: `Beuk nie mógł teraz przygotować Twojego egzemplarza. Spróbuj ponownie później.`
- **ru** Русский: `Beuk не удалось подготовить ваш экземпляр. Попробуйте позже.`
- **tr** Türkçe: `Beuk kopyanızı şu anda hazırlayamadı. Lütfen daha sonra tekrar deneyin.`
- **ar** العربية: `تعذّر على Beuk تحضير نسختك الآن. حاول مرة أخرى لاحقًا.`
- **hi** हिन्दी: `Beuk अभी आपकी प्रति तैयार नहीं कर पाया। कृपया बाद में फिर कोशिश करें।`
- **mr** मराठी: `Beuk ला आत्ता तुमची प्रत तयार करता आली नाही. कृपया नंतर पुन्हा प्रयत्न करा.`
- **ja** 日本語: `Beukはいま献本を準備できませんでした。しばらくしてからもう一度お試しください。`
- **zh-Hans** 简体中文: `Beuk 刚才没能准备好你的预发本。请稍后再试。`

### `arc.notMe.title`

- **en** (source, Claude's): Not you?
- **es** Español: `¿No eres tú?`
- **fr** Français: `Ce n'est pas vous ?`
- **de** Deutsch: `Nicht Sie?`
- **it** Italiano: `Non sei tu?`
- **pt** Português: `Não foi você?`
- **nl** Nederlands: `Bent u dit niet?`
- **pl** Polski: `To nie Ty?`
- **ru** Русский: `Это не вы?`
- **tr** Türkçe: `Siz değil misiniz?`
- **ar** العربية: `لست أنت؟`
- **hi** हिन्दी: `आपने नहीं माँगी थी?`
- **mr** मराठी: `तुम्ही मागितली नव्हती?`
- **ja** 日本語: `お心当たりがありませんか？`
- **zh-Hans** 简体中文: `不是你本人？`

### `arc.notMe.body`

- **en** (source, V's intent, verbatim): If you didn't ask for a copy of {title}, press the button. Beuk deletes your name and email from this book, closes this copy, and won't send this address mail from any author on Beuk again.
- **es** Español: `Si no pediste un ejemplar de {title}, pulsa el botón. Beuk borra tu nombre y tu correo de este libro, cierra este ejemplar y no volverá a enviar correo a esta dirección de parte de ningún autor de Beuk.`
- **fr** Français: `Si vous n'avez pas demandé d'exemplaire de {title}, appuyez sur le bouton. Beuk supprime votre nom et votre adresse e-mail de ce livre, ferme cet exemplaire et n'enverra plus d'e-mail à cette adresse de la part d'aucun auteur sur Beuk.`
- **de** Deutsch: `Wenn Sie kein Exemplar von {title} angefragt haben, drücken Sie auf die Schaltfläche. Beuk löscht Ihren Namen und Ihre E-Mail-Adresse aus diesem Buch, schließt dieses Exemplar und sendet an diese Adresse nie wieder E-Mails, egal von welchem Autor auf Beuk.`
- **it** Italiano: `Se non hai chiesto una copia di {title}, premi il pulsante. Beuk cancella il tuo nome e la tua email da questo libro, chiude questa copia e non invierà mai più email a questo indirizzo da parte di nessun autore su Beuk.`
- **pt** Português: `Se não pediu um exemplar de {title}, carregue no botão. O Beuk apaga o seu nome e o seu e-mail deste livro, fecha este exemplar e não voltará a enviar e-mails para este endereço da parte de nenhum autor no Beuk.`
- **nl** Nederlands: `Hebt u geen exemplaar van {title} aangevraagd? Druk dan op de knop. Beuk verwijdert uw naam en e-mailadres uit dit boek, sluit dit exemplaar en stuurt dit adres nooit meer e-mail namens welke auteur op Beuk dan ook.`
- **pl** Polski: `Jeśli prośba o egzemplarz „{title}” nie pochodzi od Ciebie, naciśnij przycisk. Beuk usunie Twoje imię i adres e-mail z tej książki, zamknie ten egzemplarz i nie wyśle już na ten adres żadnej wiadomości od żadnego autora w Beuk.`
- **ru** Русский: `Если вы не запрашивали экземпляр книги «{title}», нажмите кнопку. Beuk удалит ваше имя и адрес почты из этой книги, закроет этот экземпляр и больше никогда не будет присылать на этот адрес письма ни от одного автора в Beuk.`
- **tr** Türkçe: `{title} için kopya istemediyseniz düğmeye basın. Beuk adınızı ve e-posta adresinizi bu kitaptan siler, bu kopyayı kapatır ve Beuk'teki hiçbir yazar adına bu adrese bir daha e-posta göndermez.`
- **ar** العربية: `إن لم تطلب نسخة من {title}، فاضغط الزر. يحذف Beuk اسمك وبريدك الإلكتروني من هذا الكتاب، ويغلق هذه النسخة، ولن يرسل إلى هذا العنوان بريدًا من أي مؤلف على Beuk بعد الآن.`
- **hi** हिन्दी: `अगर आपने {title} की प्रति नहीं माँगी थी, तो बटन दबाएँ। Beuk इस किताब से आपका नाम और ईमेल हटा देता है, यह प्रति बंद कर देता है, और Beuk पर किसी भी लेखक की ओर से इस पते पर फिर कभी ईमेल नहीं भेजेगा।`
- **mr** मराठी: `तुम्ही {title} ची प्रत मागितली नसेल, तर बटण दाबा. Beuk या पुस्तकातून तुमचे नाव आणि ईमेल हटवते, ही प्रत बंद करते, आणि Beuk वरील कोणत्याही लेखकाकडून या पत्त्यावर पुन्हा कधीही ईमेल पाठवणार नाही.`
- **ja** 日本語: `『{title}』の献本を申し込んだ覚えがない場合は、ボタンを押してください。Beukはこの本からお名前とメールアドレスを削除し、この献本を閉じ、今後Beukのどの著者からもこのアドレスにメールを送りません。`
- **zh-Hans** 简体中文: `如果你没有申请过《{title}》，请按下按钮。Beuk 会从这本书中删除你的名字和邮箱，关闭这一份，并且不会再代表 Beuk 上的任何作者向这个地址发送邮件。`

### `arc.notMe.button`

- **en** (source, Claude's): I didn't ask for a copy
- **es** Español: `Yo no pedí ningún ejemplar`
- **fr** Français: `Je n'ai pas demandé d'exemplaire`
- **de** Deutsch: `Ich habe kein Exemplar angefragt`
- **it** Italiano: `Non ho chiesto nessuna copia`
- **pt** Português: `Não pedi nenhum exemplar`
- **nl** Nederlands: `Ik heb geen exemplaar aangevraagd`
- **pl** Polski: `To nie moja prośba`
- **ru** Русский: `Это не моя заявка`
- **tr** Türkçe: `Kopya istemedim`
- **ar** العربية: `لم أطلب نسخة`
- **hi** हिन्दी: `मैंने प्रति नहीं माँगी थी`
- **mr** मराठी: `मी प्रत मागितली नव्हती`
- **ja** 日本語: `申し込んでいません`
- **zh-Hans** 简体中文: `我没有申请过`

### `arc.notMe.done`

- **en** (source, Claude's): Beuk deleted your name and email from {title}, closed this copy, and won't send this address mail from any author on Beuk again.
- **es** Español: `Beuk ha borrado tu nombre y tu correo de {title}, ha cerrado este ejemplar y no volverá a enviar correo a esta dirección de parte de ningún autor de Beuk.`
- **fr** Français: `Beuk a supprimé votre nom et votre adresse e-mail de {title}, a fermé cet exemplaire et n'enverra plus d'e-mail à cette adresse de la part d'aucun auteur sur Beuk.`
- **de** Deutsch: `Beuk hat Ihren Namen und Ihre E-Mail-Adresse aus {title} gelöscht, dieses Exemplar geschlossen und sendet an diese Adresse nie wieder E-Mails, egal von welchem Autor auf Beuk.`
- **it** Italiano: `Beuk ha cancellato il tuo nome e la tua email da {title}, ha chiuso questa copia e non invierà mai più email a questo indirizzo da parte di nessun autore su Beuk.`
- **pt** Português: `O Beuk apagou o seu nome e o seu e-mail de {title}, fechou este exemplar e não voltará a enviar e-mails para este endereço da parte de nenhum autor no Beuk.`
- **nl** Nederlands: `Beuk heeft uw naam en e-mailadres uit {title} verwijderd, dit exemplaar gesloten en stuurt dit adres nooit meer e-mail namens welke auteur op Beuk dan ook.`
- **pl** Polski: `Beuk usunął Twoje imię i adres e-mail z „{title}”, zamknął ten egzemplarz i nie wyśle już na ten adres żadnej wiadomości od żadnego autora w Beuk.`
- **ru** Русский: `Beuk удалил ваше имя и адрес почты из книги «{title}», закрыл этот экземпляр и больше никогда не будет присылать на этот адрес письма ни от одного автора в Beuk.`
- **tr** Türkçe: `Beuk adınızı ve e-posta adresinizi {title} kitabından sildi, bu kopyayı kapattı ve Beuk'teki hiçbir yazar adına bu adrese bir daha e-posta göndermeyecek.`
- **ar** العربية: `حذف Beuk اسمك وبريدك الإلكتروني من {title}، وأغلق هذه النسخة، ولن يرسل إلى هذا العنوان بريدًا من أي مؤلف على Beuk بعد الآن.`
- **hi** हिन्दी: `Beuk ने {title} से आपका नाम और ईमेल हटा दिया है, यह प्रति बंद कर दी है, और Beuk पर किसी भी लेखक की ओर से इस पते पर फिर कभी ईमेल नहीं भेजेगा।`
- **mr** मराठी: `Beuk ने {title} मधून तुमचे नाव आणि ईमेल हटवले, ही प्रत बंद केली, आणि Beuk वरील कोणत्याही लेखकाकडून या पत्त्यावर पुन्हा कधीही ईमेल पाठवणार नाही.`
- **ja** 日本語: `Beukは『{title}』からお名前とメールアドレスを削除し、この献本を閉じました。今後Beukのどの著者からもこのアドレスにメールを送ることはありません。`
- **zh-Hans** 简体中文: `Beuk 已从《{title}》中删除你的名字和邮箱，关闭了这一份，并且不会再代表 Beuk 上的任何作者向这个地址发送邮件。`

### `arc.notMe.backups`

- **en** (source, Claude's): Like anything Beuk deletes, they can remain in older backups. The block on this address is kept in the backups too.
- **es** Español: `Como todo lo que Beuk borra, pueden seguir en copias de seguridad anteriores. El bloqueo de esta dirección también se guarda en las copias de seguridad.`
- **fr** Français: `Comme tout ce que Beuk supprime, ils peuvent subsister dans d'anciennes sauvegardes. Le blocage de cette adresse est lui aussi conservé dans les sauvegardes.`
- **de** Deutsch: `Wie alles, was Beuk löscht, können sie in älteren Sicherungen erhalten bleiben. Die Sperre dieser Adresse wird ebenfalls in den Sicherungen aufbewahrt.`
- **it** Italiano: `Come tutto ciò che Beuk cancella, possono restare nei backup precedenti. Anche il blocco di questo indirizzo viene conservato nei backup.`
- **pt** Português: `Como tudo o que o Beuk apaga, podem continuar em cópias de segurança mais antigas. O bloqueio deste endereço também fica guardado nas cópias de segurança.`
- **nl** Nederlands: `Zoals alles wat Beuk verwijdert, kunnen ze in oudere back-ups blijven staan. De blokkade van dit adres wordt ook in de back-ups bewaard.`
- **pl** Polski: `Jak wszystko, co Beuk usuwa, mogą one pozostać w starszych kopiach zapasowych. Blokada tego adresu też jest przechowywana w kopiach zapasowych.`
- **ru** Русский: `Как и всё, что удаляет Beuk, эти данные могут оставаться в старых резервных копиях. Блокировка этого адреса тоже хранится в резервных копиях.`
- **tr** Türkçe: `Beuk'in sildiği her şey gibi, bunlar da eski yedeklerde kalabilir. Bu adres için konan engel de yedeklerde saklanır.`
- **ar** العربية: `مثل كل ما يحذفه Beuk، قد يبقيان في نسخ احتياطية أقدم. ويُحفظ حظر هذا العنوان في النسخ الاحتياطية أيضًا.`
- **hi** हिन्दी: `Beuk जो कुछ भी हटाता है, उसकी तरह ये भी पुराने बैकअप में रह सकते हैं। इस पते पर लगी रोक भी बैकअप में रखी जाती है।`
- **mr** मराठी: `Beuk हटवत असलेल्या प्रत्येक गोष्टीप्रमाणे, ही माहिती जुन्या बॅकअपमध्ये राहू शकते. या पत्त्यावरची बंदीही बॅकअपमध्ये ठेवली जाते.`
- **ja** 日本語: `Beukが削除するほかのデータと同じく、古いバックアップには残っている場合があります。このアドレスのブロックもバックアップに保存されます。`
- **zh-Hans** 简体中文: `和 Beuk 删除的其他内容一样，它们可能仍保留在较早的备份中。对这个地址的屏蔽也会保存在备份中。`

### `arc.stop.title`

- **en** (source, Claude's): No more email from {author}
- **es** Español: `No recibir más correos de {author}`
- **fr** Français: `Plus aucun e-mail envoyé par {author}`
- **de** Deutsch: `Keine E-Mails mehr von {author}`
- **it** Italiano: `Niente più email da {author}`
- **pt** Português: `Não receber mais e-mails de {author}`
- **nl** Nederlands: `Geen e-mail meer van {author}`
- **pl** Polski: `{author} — bez kolejnych e-maili`
- **ru** Русский: `Отписаться от писем ({author})`
- **tr** Türkçe: `E-postaları durdur: {author}`
- **ar** العربية: `إيقاف رسائل {author}`
- **hi** हिन्दी: `{author} की ओर से अब कोई ईमेल नहीं`
- **mr** मराठी: `{author} यांच्याकडून आणखी ईमेल नको`
- **ja** 日本語: `{author}からのメールを停止`
- **zh-Hans** 简体中文: `不再接收 {author} 的邮件`

### `arc.stop.body`

- **en** (source, V's intent, verbatim): Press the button and Beuk won't send you any more email about {author}'s books. Your copy keeps working.
- **es** Español: `Pulsa el botón y Beuk no te enviará más correos sobre los libros de {author}. Tu ejemplar sigue funcionando.`
- **fr** Français: `Appuyez sur le bouton et Beuk ne vous enverra plus d'e-mails au sujet des livres écrits par {author}. Votre exemplaire continue de fonctionner.`
- **de** Deutsch: `Drücken Sie auf die Schaltfläche, dann sendet Beuk Ihnen keine E-Mails mehr zu den Büchern von {author}. Ihr Exemplar funktioniert weiter.`
- **it** Italiano: `Premi il pulsante e Beuk non ti invierà più email sui libri di {author}. La tua copia continua a funzionare.`
- **pt** Português: `Carregue no botão e o Beuk não lhe vai enviar mais e-mails sobre os livros de {author}. O seu exemplar continua a funcionar.`
- **nl** Nederlands: `Druk op de knop en Beuk stuurt u geen e-mail meer over de boeken van {author}. Uw exemplaar blijft werken.`
- **pl** Polski: `Naciśnij przycisk, a Beuk nie wyśle Ci już e-maili o książkach, które pisze {author}. Twój egzemplarz nadal działa.`
- **ru** Русский: `Нажмите кнопку, и Beuk больше не будет присылать вам письма о книгах, которые пишет {author}. Ваш экземпляр продолжит работать.`
- **tr** Türkçe: `Düğmeye basın; Beuk size {author} tarafından yazılan kitaplar hakkında artık e-posta göndermez. Kopyanız çalışmaya devam eder.`
- **ar** العربية: `اضغط الزر ولن يرسل إليك Beuk أي بريد آخر عن كتب {author}. ستبقى نسختك تعمل.`
- **hi** हिन्दी: `बटन दबाएँ, तो Beuk आपको {author} की किताबों के बारे में अब कोई ईमेल नहीं भेजेगा। आपकी प्रति काम करती रहेगी।`
- **mr** मराठी: `बटण दाबा, म्हणजे Beuk तुम्हाला {author} यांच्या पुस्तकांबद्दल आणखी ईमेल पाठवणार नाही. तुमची प्रत चालू राहील.`
- **ja** 日本語: `ボタンを押すと、Beukは{author}の本に関するメールを今後お送りしません。献本はそのまま使えます。`
- **zh-Hans** 简体中文: `按下按钮后，Beuk 不会再给你发送关于 {author} 作品的邮件。你的预发本仍然可以使用。`

### `arc.stop.button`

- **en** (source, Claude's): Stop these emails
- **es** Español: `Dejar de recibir estos correos`
- **fr** Français: `Arrêter ces e-mails`
- **de** Deutsch: `Diese E-Mails beenden`
- **it** Italiano: `Interrompi queste email`
- **pt** Português: `Parar estes e-mails`
- **nl** Nederlands: `Deze e-mails stoppen`
- **pl** Polski: `Zatrzymaj te e-maile`
- **ru** Русский: `Больше не присылать эти письма`
- **tr** Türkçe: `Bu e-postaları durdur`
- **ar** العربية: `أوقف هذه الرسائل`
- **hi** हिन्दी: `ये ईमेल रोकें`
- **mr** मराठी: `हे ईमेल थांबवा`
- **ja** 日本語: `このメールを停止する`
- **zh-Hans** 简体中文: `停止这些邮件`

### `arc.stop.done`

- **en** (source, Claude's): Beuk won't send you any more email about {author}'s books.
- **es** Español: `Beuk no te enviará más correos sobre los libros de {author}.`
- **fr** Français: `Beuk ne vous enverra plus d'e-mails au sujet des livres écrits par {author}.`
- **de** Deutsch: `Beuk sendet Ihnen keine E-Mails mehr zu den Büchern von {author}.`
- **it** Italiano: `Beuk non ti invierà più email sui libri di {author}.`
- **pt** Português: `O Beuk não lhe vai enviar mais e-mails sobre os livros de {author}.`
- **nl** Nederlands: `Beuk stuurt u geen e-mail meer over de boeken van {author}.`
- **pl** Polski: `Beuk nie wyśle Ci już e-maili o książkach, które pisze {author}.`
- **ru** Русский: `Beuk больше не будет присылать вам письма о книгах, которые пишет {author}.`
- **tr** Türkçe: `Beuk size {author} tarafından yazılan kitaplar hakkında artık e-posta göndermeyecek.`
- **ar** العربية: `لن يرسل إليك Beuk أي بريد آخر عن كتب {author}.`
- **hi** हिन्दी: `Beuk अब आपको {author} की किताबों के बारे में कोई ईमेल नहीं भेजेगा।`
- **mr** मराठी: `Beuk तुम्हाला {author} यांच्या पुस्तकांबद्दल आणखी ईमेल पाठवणार नाही.`
- **ja** 日本語: `Beukは{author}の本に関するメールを今後お送りしません。`
- **zh-Hans** 简体中文: `Beuk 不会再给你发送关于 {author} 作品的邮件。`

### `arc.stop.doneCopy`

- **en** (source, Claude's — final fix wave): Your copy keeps working.
- **es** Español: `Tu ejemplar sigue funcionando.`
- **fr** Français: `Votre exemplaire continue de fonctionner.`
- **de** Deutsch: `Ihr Exemplar funktioniert weiter.`
- **it** Italiano: `La tua copia continua a funzionare.`
- **pt** Português: `O seu exemplar continua a funcionar.`
- **nl** Nederlands: `Uw exemplaar blijft werken.`
- **pl** Polski: `Twój egzemplarz nadal działa.`
- **ru** Русский: `Ваш экземпляр продолжит работать.`
- **tr** Türkçe: `Kopyanız çalışmaya devam eder.`
- **ar** العربية: `ستبقى نسختك تعمل.`
- **hi** हिन्दी: `आपकी प्रति काम करती रहेगी।`
- **mr** मराठी: `तुमची प्रत चालू राहील.`
- **ja** 日本語: `献本はそのまま使えます。`
- **zh-Hans** 简体中文: `你的预发本仍然可以使用。`

### `arc.mail.doneTitle`

- **en** (source, Claude's): Done
- **es** Español: `Hecho`
- **fr** Français: `C'est fait`
- **de** Deutsch: `Erledigt`
- **it** Italiano: `Fatto`
- **pt** Português: `Feito`
- **nl** Nederlands: `Klaar`
- **pl** Polski: `Gotowe`
- **ru** Русский: `Готово`
- **tr** Türkçe: `Tamam`
- **ar** العربية: `تم`
- **hi** हिन्दी: `हो गया`
- **mr** मराठी: `झाले`
- **ja** 日本語: `完了しました`
- **zh-Hans** 简体中文: `已完成`

### `arc.mail.unavailable`

- **en** (source, Claude's): Beuk can't do this right now, so nothing was changed. Please try again later.
- **es** Español: `Beuk no puede hacer esto ahora mismo, así que no se ha cambiado nada. Vuelve a intentarlo más tarde.`
- **fr** Français: `Beuk ne peut pas faire cela pour le moment : rien n'a donc été modifié. Veuillez réessayer plus tard.`
- **de** Deutsch: `Beuk kann das gerade nicht tun, daher wurde nichts geändert. Bitte versuchen Sie es später noch einmal.`
- **it** Italiano: `Beuk non può farlo in questo momento, quindi non è stato cambiato nulla. Riprova più tardi.`
- **pt** Português: `O Beuk não consegue fazer isto neste momento, por isso nada foi alterado. Tente novamente mais tarde.`
- **nl** Nederlands: `Beuk kan dit nu niet doen, dus er is niets veranderd. Probeer het later opnieuw.`
- **pl** Polski: `Beuk nie może teraz tego zrobić, więc nic nie zostało zmienione. Spróbuj ponownie później.`
- **ru** Русский: `Сейчас Beuk не может это сделать, поэтому ничего не изменилось. Попробуйте позже.`
- **tr** Türkçe: `Beuk bunu şu anda yapamıyor, bu yüzden hiçbir şey değişmedi. Lütfen daha sonra tekrar deneyin.`
- **ar** العربية: `لا يستطيع Beuk فعل ذلك الآن، لذا لم يتغيّر شيء. حاول مرة أخرى لاحقًا.`
- **hi** हिन्दी: `Beuk अभी यह नहीं कर सकता, इसलिए कुछ नहीं बदला गया। कृपया बाद में फिर कोशिश करें।`
- **mr** मराठी: `Beuk सध्या हे करू शकत नाही, त्यामुळे काहीही बदलले नाही. कृपया नंतर पुन्हा प्रयत्न करा.`
- **ja** 日本語: `Beukはいまこの操作を行えないため、何も変更されていません。しばらくしてからもう一度お試しください。`
- **zh-Hans** 简体中文: `Beuk 现在无法执行此操作，因此没有做任何更改。请稍后再试。`

### `arc.page.unknownTitle`

- **en** (source, Claude's): We couldn't find this page
- **es** Español: `No hemos encontrado esta página`
- **fr** Français: `Nous n'avons pas trouvé cette page`
- **de** Deutsch: `Wir konnten diese Seite nicht finden`
- **it** Italiano: `Non abbiamo trovato questa pagina`
- **pt** Português: `Não encontrámos esta página`
- **nl** Nederlands: `We konden deze pagina niet vinden`
- **pl** Polski: `Nie znaleźliśmy tej strony`
- **ru** Русский: `Мы не нашли эту страницу`
- **tr** Türkçe: `Bu sayfayı bulamadık`
- **ar** العربية: `لم نعثر على هذه الصفحة`
- **hi** हिन्दी: `हमें यह पेज नहीं मिला`
- **mr** मराठी: `आम्हाला हे पान सापडले नाही`
- **ja** 日本語: `このページが見つかりませんでした`
- **zh-Hans** 简体中文: `找不到这个页面`

### `arc.page.unknown`

- **en** (source, Claude's): The link may be incomplete. Check that it was copied in full.
- **es** Español: `Puede que el enlace esté incompleto. Comprueba que lo copiaste entero.`
- **fr** Français: `Le lien est peut-être incomplet. Vérifiez qu'il a été copié en entier.`
- **de** Deutsch: `Der Link ist vielleicht unvollständig. Prüfen Sie, ob er vollständig kopiert wurde.`
- **it** Italiano: `Il link potrebbe essere incompleto. Controlla di averlo copiato per intero.`
- **pt** Português: `O link pode estar incompleto. Verifique se foi copiado por inteiro.`
- **nl** Nederlands: `De link is misschien onvolledig. Controleer of hij volledig is gekopieerd.`
- **pl** Polski: `Link może być niepełny. Sprawdź, czy został skopiowany w całości.`
- **ru** Русский: `Возможно, ссылка неполная. Проверьте, что она скопирована целиком.`
- **tr** Türkçe: `Bağlantı eksik olabilir. Tamamen kopyalandığından emin olun.`
- **ar** العربية: `قد يكون الرابط ناقصًا. تحقّق من نسخه كاملًا.`
- **hi** हिन्दी: `हो सकता है लिंक अधूरा हो। देख लें कि वह पूरा कॉपी हुआ है।`
- **mr** मराठी: `लिंक अपूर्ण असू शकते. ती पूर्ण कॉपी झाली आहे का ते तपासा.`
- **ja** 日本語: `リンクが途中で切れている可能性があります。すべてコピーされているか確認してください。`
- **zh-Hans** 简体中文: `链接可能不完整。请检查是否已完整复制。`

### `arc.page.closedTitle`

- **en** (source, Claude's): Sign-ups have closed
- **es** Español: `Las inscripciones están cerradas`
- **fr** Français: `Les inscriptions sont closes`
- **de** Deutsch: `Die Anmeldung ist geschlossen`
- **it** Italiano: `Le iscrizioni sono chiuse`
- **pt** Português: `As inscrições estão fechadas`
- **nl** Nederlands: `De aanmelding is gesloten`
- **pl** Polski: `Zapisy są zamknięte`
- **ru** Русский: `Запись закрыта`
- **tr** Türkçe: `Kayıtlar kapandı`
- **ar** العربية: `أُغلق التسجيل`
- **hi** हिन्दी: `साइन अप बंद हो चुके हैं`
- **mr** मराठी: `नोंदणी बंद झाली आहे`
- **ja** 日本語: `申し込みは締め切りました`
- **zh-Hans** 简体中文: `报名已截止`

### `arc.foot.privacy`

- **en** (source, Claude's): Privacy
- **es** Español: `Privacidad`
- **fr** Français: `Confidentialité`
- **de** Deutsch: `Datenschutz`
- **it** Italiano: `Privacy`
- **pt** Português: `Privacidade`
- **nl** Nederlands: `Privacy`
- **pl** Polski: `Prywatność`
- **ru** Русский: `Конфиденциальность`
- **tr** Türkçe: `Gizlilik`
- **ar** العربية: `الخصوصية`
- **hi** हिन्दी: `प्राइवेसी`
- **mr** मराठी: `गोपनीयता`
- **ja** 日本語: `プライバシー`
- **zh-Hans** 简体中文: `隐私`

### `arc.foot.terms`

- **en** (source, Claude's): Terms
- **es** Español: `Condiciones`
- **fr** Français: `Conditions`
- **de** Deutsch: `Nutzungsbedingungen`
- **it** Italiano: `Termini`
- **pt** Português: `Termos`
- **nl** Nederlands: `Voorwaarden`
- **pl** Polski: `Warunki`
- **ru** Русский: `Условия`
- **tr** Türkçe: `Koşullar`
- **ar** العربية: `الشروط`
- **hi** हिन्दी: `नियम और शर्तें`
- **mr** मराठी: `अटी`
- **ja** 日本語: `利用規約`
- **zh-Hans** 简体中文: `条款`

## 10. Across both pages (3 keys, 2026-11-26)

The chapter settings' Fit row for the opening plate has a third choice, "Across both pages": one picture spans the left page
and the chapter's first page (`studio/src/pictures/ArtRows.tsx`). Its 3 keys sit in each language's main `UI_STRINGS` pack in
`client/index.html`, beside `editor.plateFitFill` and `editor.plateFitWhole`. Until this draft the 12 other languages held the
English as a stand-in. English is the source. The 12 other languages below are drafts written by Claude: not approved, not read
by a native speaker. Hindi and Marathi came with main (section 7) after these drafts were made; their drafts of the 3 keys
were added when main f604357 was merged into this branch (2026-11-27), in the `BEUK:ui-hi-mr` block after
`editor.plateFitWhole`, and are listed under "Hindi and Marathi" at the end of this section.

What each one is:

- `editor.plateFitAcross`: the third option in the Fit picker, after "Fill the page" and "Show the whole picture". "Use on every
  chapter" shows the same words as a value (`studio/src/chapters/everych.ts`, `FIT_SAID`).
- `editor.plateAcrossNote`: shown under the picker while Across is chosen.
- `editor.plateAcrossSoft`: shown under it too when the picture gives under 200 pixels per inch across the spread. `{ppi}` is a
  whole number.

How the drafts were made:

- The option takes the form of its two neighbours in each language: an infinitive in **es**, **fr**, **pt**, **de**, **nl**,
  **ru** (*Abarcar*, *Couvrir*, *Ocupar*, *überspannen*, *overspannen*, *Разместить*), an imperative in **it**, **pl**, **tr**
  (*Copri*, *Rozłóż*, *yay*), a verbal noun in **ar** (*الامتداد*), a verb phrase in **ja** and **zh-Hans**.
- "Backdrop" is each pack's own `editor.backdrop` word (*fondo*, *arrière-plan*, *Hintergrund*, *sfondo*, *fundo*, *achtergrond*,
  *tło*, *фон*, *arka plan*, *خلفية*, *背景*, *背景*).
- "Print soft" follows each pack's `preflight.f.dpi.name` ("A picture will print softly"): *borrosa*, *floue*, *weich gedruckt*,
  *morbida*, *desfocada*, *zacht gedrukt*, *miękko*, *мягко*, *yumuşak*, *باهتة الحدة*, *柔らかく*, *发虚*.
- "Pixels per inch" is spelled out as the English is, with each pack's word for pixel (`tips.device`: pt-PT *píxeis*) and inch
  (`preflight.f.dpi.detail`: *pulgada*, *pouce*, *Zoll*, *pollice*, *polegada*, *inch*, *cal*, *дюйм*, *inç*, *بوصة*, *インチ*, *英寸*).
- `{ppi}` is kept byte for byte; no exclamation marks.

Points worth a look when you read them:

- **pl** and **ru**: a bare number before "pixels" must agree with it (152 *piksele*, 155 *pikseli*; 152 *пикселя*, 155
  *пикселей*), and one string cannot. **pl** puts the count in the genitive after *rozdzielczość*, where every count takes
  *pikseli*; **ru** uses the unit abbreviation *пикс./дюйм*, which does not change. If you prefer *ppi* (as `tips.device`
  and `preview.desk.facts` already use), it is one word in each.
- "Facing page": *página de enfrente*, *page en regard*, *gegenüberliegende Seite*, *pagina a fronte*, *página oposta*,
  *tegenoverliggende pagina*, *strona naprzeciwko*, *страница напротив*, *karşı sayfa*, *الصفحة المقابلة*, *向かいのページ*, *对页*.
- "Set aside" means kept but not drawn. **ja** says *保留されます* (held back) and **zh-Hans** *搁置* (shelved) to keep that sense;
  **de** says *bleibt außen vor*. If one of them reads as "deleted", that is the one to change.
- **ru** `editor.plateFitAcross` is *Разместить на обеих страницах*, echoing the row's label *Размещение*; the pack's word
  for a spread, *разворот* (`piv.prev`), would give *На весь разворот*, the usual print phrase. The English avoids "spread",
  so the draft does too. **de** *überspannen* and **nl** *overspannen* ("span") are the same choice.
- **ar** keeps `{ppi} بكسل` with the singular after the number, as `tips.device` does with `{res} بكسل`.

### `editor.plateFitAcross`

- **en** (source): Across both pages
- **es** Español: `Abarcar las dos páginas`
- **fr** Français: `Couvrir les deux pages`
- **de** Deutsch: `Beide Seiten überspannen`
- **it** Italiano: `Copri entrambe le pagine`
- **pt** Português: `Ocupar as duas páginas`
- **nl** Nederlands: `Beide pagina's overspannen`
- **pl** Polski: `Rozłóż na obie strony`
- **ru** Русский: `Разместить на обеих страницах`
- **tr** Türkçe: `İki sayfaya yay`
- **ar** العربية: `الامتداد على الصفحتين`
- **ja** 日本語: `両ページにまたがる`
- **zh-Hans** 简体中文: `横跨两页`

### `editor.plateAcrossNote`

- **en** (source): The picture also covers the facing page, so this chapter's backdrop is set aside while this is chosen.
- **es** Español: `La imagen cubre también la página de enfrente, así que el fondo de este capítulo se deja a un lado mientras esté elegida esta opción.`
- **fr** Français: `L'image couvre aussi la page en regard, donc l'arrière-plan de ce chapitre est mis de côté tant que ce choix est retenu.`
- **de** Deutsch: `Das Bild bedeckt auch die gegenüberliegende Seite, daher bleibt der Hintergrund dieses Kapitels außen vor, solange dies gewählt ist.`
- **it** Italiano: `L'immagine copre anche la pagina a fronte, quindi lo sfondo di questo capitolo viene messo da parte finché questa scelta è attiva.`
- **pt** Português: `A imagem cobre também a página oposta, por isso o fundo deste capítulo fica de parte enquanto esta opção estiver escolhida.`
- **nl** Nederlands: `De afbeelding bedekt ook de tegenoverliggende pagina, dus de achtergrond van dit hoofdstuk wordt opzijgezet zolang dit gekozen is.`
- **pl** Polski: `Obraz zakrywa też stronę naprzeciwko, więc tło tego rozdziału zostaje odłożone na bok, dopóki ta opcja jest wybrana.`
- **ru** Русский: `Изображение занимает и страницу напротив, поэтому фон этой главы откладывается, пока выбран этот вариант.`
- **tr** Türkçe: `Resim karşı sayfayı da kaplar; bu yüzden bu seçenek seçiliyken bu bölümün arka planı bir kenara bırakılır.`
- **ar** العربية: `تغطي الصورة الصفحة المقابلة أيضًا، لذا تُنحّى خلفية هذا الفصل جانبًا ما دام هذا الخيار مختارًا.`
- **ja** 日本語: `絵は向かいのページも覆うため、これを選んでいる間、この章の背景は保留されます。`
- **zh-Hans** 简体中文: `图片也会覆盖对页，因此选择此项期间，本章的背景会被搁置。`

### `editor.plateAcrossSoft`

- **en** (source): This picture gives {ppi} pixels per inch across both pages; it may print soft.
- **es** Español: `Esta imagen da {ppi} píxeles por pulgada en las dos páginas; puede imprimirse borrosa.`
- **fr** Français: `Cette image donne {ppi} pixels par pouce sur les deux pages ; elle risque de s'imprimer floue.`
- **de** Deutsch: `Dieses Bild liefert über beide Seiten {ppi} Pixel pro Zoll; es wird womöglich weich gedruckt.`
- **it** Italiano: `Questa immagine dà {ppi} pixel per pollice su entrambe le pagine; potrebbe essere stampata morbida.`
- **pt** Português: `Esta imagem dá {ppi} píxeis por polegada nas duas páginas; pode imprimir desfocada.`
- **nl** Nederlands: `Deze afbeelding geeft over beide pagina's {ppi} pixels per inch; ze kan zacht gedrukt worden.`
- **pl** Polski: `Ten obraz ma na obu stronach rozdzielczość {ppi} pikseli na cal; może wydrukować się miękko.`
- **ru** Русский: `На обеих страницах у этого изображения {ppi} пикс./дюйм; оно может напечататься мягко.`
- **tr** Türkçe: `Bu resim iki sayfa boyunca inç başına {ppi} piksel veriyor; yumuşak basılabilir.`
- **ar** العربية: `تعطي هذه الصورة {ppi} بكسل في البوصة عبر الصفحتين؛ وقد تُطبع باهتة الحدة.`
- **ja** 日本語: `この絵は両ページにわたって1インチあたり {ppi} ピクセルです。柔らかく印刷されるおそれがあります。`
- **zh-Hans** 简体中文: `这张图片在两页上为每英寸 {ppi} 像素，印出来可能会发虚。`

### Hindi and Marathi (6 strings, 2026-11-27)

Added when main f604357 (with the hi and mr packs) was merged into this branch: the l10n guard (`tests/localization.test.ts`)
named exactly these 3 keys as missing from hi and mr. **All 6 are UNSIGNED drafts; none is approved.** They were drafted by
Claude by hand, with `docs/ui-hi-mr-glossary.md` and the neighbouring hi/mr strings (no translation service or API was
called), in the packs' register: Hindi with आप, Marathi with तुम्ही, no nukta in Marathi, `{ppi}` byte for byte.

How they were made:

- The option takes the imperative of its two neighbours (hi `पूरा पेज भरें` / `पूरी तस्वीर दिखाएँ`, mr `पूर्ण पान भरा` /
  `संपूर्ण चित्र दाखवा`): hi *फैलाएँ* ("spread it"), mr *पसरवा*.
- Page is each pack's word (glossary: hi पेज, mr पान); picture is hi तस्वीर, mr चित्र; backdrop is `editor.backdrop`'s word
  (hi पृष्ठभूमि, mr पार्श्वभूमी).
- "Print soft" follows each pack's `preflight.f.dpi.name` (hi `एक तस्वीर धुँधली छपेगी`, mr `एक चित्र धूसर छापले जाईल`);
  "pixels per inch" follows `covermk.picSoft` (hi and mr `पिक्सेल प्रति इंच`).

Points worth a look:

- "Set aside" (kept, not drawn) is hi *अलग रखी जाती है* and mr *बाजूला ठेवली जाते*. If either reads as "removed", that is the
  one to change.
- "Facing page" is hi *सामने वाला पेज*, mr *समोरचे पान*. The packs' word for a spread (hi पेज-जोड़ी, mr पानांची जोडी) is
  avoided, as the English avoids "spread".
- hi has धुँधली (as `preflight.f.dpi.name`); `covermk.picSoft` spells it धुंधली. One spelling may be wanted pack-wide.

#### `editor.plateFitAcross`

- **en** (source): Across both pages
- **hi** हिन्दी: `दोनों पेजों पर फैलाएँ`
- **mr** मराठी: `दोन्ही पानांवर पसरवा`

#### `editor.plateAcrossNote`

- **en** (source): The picture also covers the facing page, so this chapter's backdrop is set aside while this is chosen.
- **hi** हिन्दी: `तस्वीर सामने वाले पेज को भी ढकती है, इसलिए जब तक यह चुना है, इस अध्याय की पृष्ठभूमि अलग रखी जाती है।`
- **mr** मराठी: `चित्र समोरचे पानही झाकते, त्यामुळे हे निवडलेले असेपर्यंत या प्रकरणाची पार्श्वभूमी बाजूला ठेवली जाते.`

#### `editor.plateAcrossSoft`

- **en** (source): This picture gives {ppi} pixels per inch across both pages; it may print soft.
- **hi** हिन्दी: `यह तस्वीर दोनों पेजों पर {ppi} पिक्सेल प्रति इंच देती है; यह धुँधली छप सकती है।`
- **mr** मराठी: `हे चित्र दोन्ही पानांवर {ppi} पिक्सेल प्रति इंच देते; ते धूसर छापले जाऊ शकते.`

## 11. An imported advance review copy (3 keys, 2026-11-28)

An ARC copy Beuk stamped for one reader can be imported back into Beuk; it now stays an ARC copy (design
`docs/superpowers/specs/2026-11-28-arc-copy-import-design.md`, V's option "B"; `client/index.html` `BEUK:arccopy`). Its 3 keys
sit in `client/index.html` `UI_STRINGS`: the `BEUK:arccopystrings` block (`ARCCOPY_STRINGS`, English and the 12 packs beside
it, right after the `BEUK:arc` block) and, for Hindi and Marathi, the `BEUK:ui-hi-mr` block, in English key order after
`arcp.datesBad`. **English is Claude's, for V to confirm in the PR. All 14 other languages below are drafts written by Claude
by hand: not approved, not read by a native speaker.** No translation service or API was called.

What each one is:

- `ir.k.arcCopy`: the import report's line, in its "book" part, when the file is an ARC copy and a line in it names the
  reader. `{name}` is the reader's name as the stamp gave it (the stamp itself is English in every language, ARC ruling F16).
  The sentence is the design's, word for word.
- `ir.k.arcCopyNameless`: the same line when the package names a reader (its id) but no line in the file says who: the
  writer deleted the stamp line by hand before exporting (controller ruling 2: its own key).
- `arcp.arcCopyRefused`: the ARC panel's answer when the author starts an ARC for a book that is itself an imported ARC copy
  (the server refuses it with the code `book-is-arc-copy`, `src/arc/campaigns.ts`; the reader copies could not be stamped).
  The English is the controller's example sentence, word for word.

How the drafts were made:

- "Advance review copy" is each pack's own word for one ARC copy, the singular of its `arcp.secH`: *ejemplar anticipado*,
  *exemplaire en avant-première*, *Vorab-Exemplar*, *copia in anteprima*, *exemplar antecipado*, *voorpublicatie-exemplaar*,
  *egzemplarz przedpremierowy*, *сигнальный экземпляр*, *ön okuma kopyası*, *نسخة مسبقة للقرّاء*, *発売前の献本*, *预发本*,
  hi *रिलीज़ से पहले की प्रति*, mr *प्रकाशनापूर्वीची प्रत*.
- "Copyright page" is each pack's `import.type.copyright` (*página de créditos*, *page de copyright*, *Impressum*, *pagina del
  copyright*, *página de direitos*, *copyrightpagina*, *strona redakcyjna*, *страница с выходными данными*, *telif sayfası*,
  *صفحة حقوق النشر*, ja *著作権ページ* (the pack's label is *奥付・著作権ページ*; the shorter form reads better in a sentence),
  *版权页*, hi *कॉपीराइट पेज*, mr *कॉपीराइट पान*).
- `{name}` byte for byte, nothing added; address form as each pack (no direct address is needed in these three).
- **pl** puts `{name}` after a colon (*przygotowany dla: {name}*) and **ru** names it as the recipient after a colon
  (*получатель: {name}*), so the name stays in the nominative, as section 8's confirms do. **tr** uses *{name} için*, which takes
  any name without a suffix. **mr** uses the respectful *{name} यांच्यासाठी*.

Points worth a look:

- **de** says *Sein Impressum behält diese Zeile*: the pack's word for the copyright page is *Impressum*.
- **ja** omits さん after `{name}` (the name is the reader's as the stamp gave it).
- **ar** says *أُعدّت من أجل {name}* rather than attaching *لـ* to a name that may be in Latin letters.
- `arcp.arcCopyRefused`: **es** *ya es* ("is already"), **it** *già di per sé*, **pt** *ele próprio*, **pl** and **ru** repeat the
  noun instead of "as one" (*jako egzemplarza przedpremierowego*, *как сигнальный экземпляр*), **hi** and **mr** say "as such a
  copy" (*वैसी प्रति के रूप में*, *तशी प्रत म्हणून*).

### `ir.k.arcCopy`

- **en** (source, the design's): This is an advance review copy, prepared for {name}. Its copyright page keeps that line.
- **es** Español: `Es un ejemplar anticipado, preparado para {name}. Su página de créditos conserva esa línea.`
- **fr** Français: `Ceci est un exemplaire en avant-première, préparé pour {name}. Sa page de copyright garde cette ligne.`
- **de** Deutsch: `Dies ist ein Vorab-Exemplar, erstellt für {name}. Sein Impressum behält diese Zeile.`
- **it** Italiano: `Questa è una copia in anteprima, preparata per {name}. La sua pagina del copyright conserva quella riga.`
- **pt** Português: `Este é um exemplar antecipado, preparado para {name}. A sua página de direitos mantém essa linha.`
- **nl** Nederlands: `Dit is een voorpublicatie-exemplaar, gemaakt voor {name}. De copyrightpagina behoudt die regel.`
- **pl** Polski: `To egzemplarz przedpremierowy, przygotowany dla: {name}. Jego strona redakcyjna zachowuje ten wiersz.`
- **ru** Русский: `Это сигнальный экземпляр; получатель: {name}. На его странице с выходными данными эта строка сохраняется.`
- **tr** Türkçe: `Bu, {name} için hazırlanmış bir ön okuma kopyası. Telif sayfası o satırı korur.`
- **ar** العربية: `هذه نسخة مسبقة للقرّاء، أُعدّت من أجل {name}. وتحتفظ صفحة حقوق النشر فيها بذلك السطر.`
- **ja** 日本語: `これは {name} 向けに用意された発売前の献本です。著作権ページにはその一行が残ります。`
- **zh-Hans** 简体中文: `这是为 {name} 准备的预发本。它的版权页保留了这一行。`

### `ir.k.arcCopyNameless`

- **en** (source, Claude's): This is an advance review copy, but no line in it says who it was prepared for.
- **es** Español: `Es un ejemplar anticipado, pero ninguna línea dice para quién se preparó.`
- **fr** Français: `Ceci est un exemplaire en avant-première, mais aucune ligne n'indique pour qui il a été préparé.`
- **de** Deutsch: `Dies ist ein Vorab-Exemplar, aber keine Zeile darin sagt, für wen es erstellt wurde.`
- **it** Italiano: `Questa è una copia in anteprima, ma nessuna riga dice per chi è stata preparata.`
- **pt** Português: `Este é um exemplar antecipado, mas nenhuma linha diz para quem foi preparado.`
- **nl** Nederlands: `Dit is een voorpublicatie-exemplaar, maar geen regel erin zegt voor wie het gemaakt is.`
- **pl** Polski: `To egzemplarz przedpremierowy, ale żaden wiersz w nim nie mówi, dla kogo go przygotowano.`
- **ru** Русский: `Это сигнальный экземпляр, но ни одна строка в нём не говорит, для кого он подготовлен.`
- **tr** Türkçe: `Bu bir ön okuma kopyası, ama içindeki hiçbir satır kimin için hazırlandığını söylemiyor.`
- **ar** العربية: `هذه نسخة مسبقة للقرّاء، لكن لا يذكر أي سطر فيها لمن أُعدّت.`
- **ja** 日本語: `これは発売前の献本ですが、誰のために用意されたかを示す行がありません。`
- **zh-Hans** 简体中文: `这是一本预发本，但其中没有哪一行写明它是为谁准备的。`

### `arcp.arcCopyRefused`

- **en** (source, the controller's): This book is itself an advance review copy, so it can't be sent out as one.
- **es** Español: `Este libro ya es un ejemplar anticipado, así que no puede enviarse como uno.`
- **fr** Français: `Ce livre est lui-même un exemplaire en avant-première ; il ne peut donc pas être envoyé comme tel.`
- **de** Deutsch: `Dieses Buch ist selbst ein Vorab-Exemplar und kann deshalb nicht als solches verschickt werden.`
- **it** Italiano: `Questo libro è già di per sé una copia in anteprima, quindi non può essere inviato come tale.`
- **pt** Português: `Este livro é ele próprio um exemplar antecipado, por isso não pode ser enviado como tal.`
- **nl** Nederlands: `Dit boek is zelf een voorpublicatie-exemplaar, dus het kan niet als zodanig worden verstuurd.`
- **pl** Polski: `Ta książka sama jest egzemplarzem przedpremierowym, więc nie można jej rozesłać jako egzemplarza przedpremierowego.`
- **ru** Русский: `Эта книга сама является сигнальным экземпляром, поэтому разослать её как сигнальный экземпляр нельзя.`
- **tr** Türkçe: `Bu kitap zaten bir ön okuma kopyası, bu yüzden ön okuma kopyası olarak gönderilemez.`
- **ar** العربية: `هذا الكتاب نفسه نسخة مسبقة للقرّاء، لذا لا يمكن إرساله بوصفه نسخة مسبقة.`
- **ja** 日本語: `この本はそれ自体が発売前の献本なので、献本として送ることはできません。`
- **zh-Hans** 简体中文: `这本书本身就是预发本，所以不能作为预发本发出。`

### Hindi and Marathi (6 strings, 2026-11-28)

**All 6 are UNSIGNED drafts; none is approved.** Drafted by Claude by hand, with `docs/ui-hi-mr-glossary.md`'s register and the
neighbouring hi/mr strings (no translation service or API was called): Hindi with आप where an address is needed, Marathi with
तुम्ही, no nukta in Marathi, `{name}` byte for byte.

#### `ir.k.arcCopy`

- **en** (source): This is an advance review copy, prepared for {name}. Its copyright page keeps that line.
- **hi** हिन्दी: `यह {name} के लिए तैयार की गई रिलीज़ से पहले की प्रति है। इसके कॉपीराइट पेज पर वह पंक्ति बनी रहती है।`
- **mr** मराठी: `ही {name} यांच्यासाठी तयार केलेली प्रकाशनापूर्वीची प्रत आहे. तिच्या कॉपीराइट पानावर ती ओळ तशीच राहते.`

#### `ir.k.arcCopyNameless`

- **en** (source): This is an advance review copy, but no line in it says who it was prepared for.
- **hi** हिन्दी: `यह रिलीज़ से पहले की प्रति है, पर इसकी कोई भी पंक्ति यह नहीं बताती कि यह किसके लिए तैयार की गई थी।`
- **mr** मराठी: `ही प्रकाशनापूर्वीची प्रत आहे, पण ती कोणासाठी तयार केली हे तिच्यातली कोणतीही ओळ सांगत नाही.`

#### `arcp.arcCopyRefused`

- **en** (source): This book is itself an advance review copy, so it can't be sent out as one.
- **hi** हिन्दी: `यह किताब खुद रिलीज़ से पहले की एक प्रति है, इसलिए इसे वैसी प्रति के रूप में नहीं भेजा जा सकता।`
- **mr** मराठी: `हे पुस्तक स्वतःच प्रकाशनापूर्वीची प्रत आहे, त्यामुळे ते तशी प्रत म्हणून पाठवता येत नाही.`

## 12. The keys in "See the whole book first" (2 keys, 2026-11-28; 3 until 2026-11-29)

**2026-11-29:** `proof.progress` (the frame's progress bar) is gone with the frame; its entry is removed. The
two `piv.live*` keys remain.

Keyboard reading in the two views under Export → "See the whole book first" (V's "go", 2026-11-28; `client/index.html`
`BEUK:proofkeys`). Its 2 keys sit in `client/index.html` `UI_STRINGS`: the
`BEUK:proofkeys` block (`PROOFKEYS_STRINGS`, English and the 12 packs beside it, right after the `BEUK:exportproof`
block) and, for Hindi and Marathi, the `BEUK:ui-hi-mr` block, after `proof.failed`. **English is Claude's (the first
from the brief, "Pages {a}–{b} of {n}"; the other Claude's own), for V to confirm in the PR. All 14 other languages
below are drafts written by Claude by hand: not approved, not read by a native speaker.** No translation service or API
was called.

What each one is:

- `piv.livePages`: what the Print Interior View says to a screen reader (a polite live region, `#pivLive`) when a spread
  of two pages is turned to, by a key or by its Previous/Next buttons. `{a}` and `{b}` are the spread's two page numbers,
  `{n}` the number of the book's last page. Never shown on screen.
- `piv.livePage`: the same for a spread of one page (the first page, and a last page alone): the brief's one string
  would have said "Pages 1–1".
How the drafts were made:

- `{a}`, `{b}` and `{n}` byte for byte, each once; the en dash as in each pack's `piv.pagesRange`, whose word for "pages"
  each draft reuses (with `piv.pageOne`'s for one page), and each pack's "of" from its `piv.spreadOf` (de, es, fr, it,
  nl, pl, pt, ru, ar, hi, mr). **tr**, **ja** and **zh-Hans** follow their own `piv.spreadOf` shapes ("{a} / {b}",
  "{a} / {b}", "共") rather than a word for "of".
Points worth a look:

- **ar** `piv.livePage` says *الصفحة* (the page) where `piv.pageOne` says *صفحة* (a page): with "of {n}" the definite
  form reads better. The native reader decides.
- **ja** repeats ページ ("{a}–{b} ページ / 全 {n} ページ"); a shorter "{a}–{b} / {n} ページ" is possible.

### `piv.livePages`

- **en** (source, the brief's): Pages {a}–{b} of {n}
- **es** Español: `Páginas {a}–{b} de {n}`
- **fr** Français: `Pages {a}–{b} sur {n}`
- **de** Deutsch: `Seiten {a}–{b} von {n}`
- **it** Italiano: `Pagine {a}–{b} di {n}`
- **pt** Português: `Páginas {a}–{b} de {n}`
- **nl** Nederlands: `Pagina's {a}–{b} van {n}`
- **pl** Polski: `Strony {a}–{b} z {n}`
- **ru** Русский: `Страницы {a}–{b} из {n}`
- **tr** Türkçe: `Sayfa {a}–{b} / {n}`
- **ar** العربية: `الصفحات {a}–{b} من {n}`
- **hi** हिन्दी: `{n} में से पेज {a}–{b}`
- **mr** मराठी: `{n} पैकी पाने {a}–{b}`
- **ja** 日本語: `{a}–{b} ページ / 全 {n} ページ`
- **zh-Hans** 简体中文: `第 {a}–{b} 页，共 {n} 页`

### `piv.livePage`

- **en** (source, Claude's): Page {a} of {n}
- **es** Español: `Página {a} de {n}`
- **fr** Français: `Page {a} sur {n}`
- **de** Deutsch: `Seite {a} von {n}`
- **it** Italiano: `Pagina {a} di {n}`
- **pt** Português: `Página {a} de {n}`
- **nl** Nederlands: `Pagina {a} van {n}`
- **pl** Polski: `Strona {a} z {n}`
- **ru** Русский: `Страница {a} из {n}`
- **tr** Türkçe: `Sayfa {a} / {n}`
- **ar** العربية: `الصفحة {a} من {n}`
- **hi** हिन्दी: `{n} में से पेज {a}`
- **mr** मराठी: `{n} पैकी पान {a}`
- **ja** 日本語: `{a} ページ / 全 {n} ページ`
- **zh-Hans** 简体中文: `第 {a} 页，共 {n} 页`

## 13. The book viewer (27 keys, 2026-11-29)

The book viewer under Export → "See the whole book first" (`studio/src/viewer/viewer.ts`; the prototype V accepted on
2026-11-28). Its 27 keys sit in `client/index.html` `UI_STRINGS`: the `BEUK:bookviewer` block (`BOOKVIEWER_STRINGS`,
English and the 12 packs beside it, right after the `BEUK:proofkeys` block) and, for Hindi and Marathi, the `BEUK:ui-hi-mr`
block, after `piv.livePage` (until 2026-11-29 after `proof.progress`, since removed). **English is Claude's (most of it the prototype's own words), for V to confirm in the PR.
All 14 other languages below are drafts written by Claude by hand: not approved, not read by a native speaker.** No
translation service or API was called. The section number may change when another branch's section 13 merges first.
`bv.coverPos` / `bv.coverPosPlural` are one count (1.0's "Plural" twin); languages with more plural forms (pl, ru, ar)
carry only the two here, a known gap.

### `bv.print`

- **en** (source, Claude's): Print
- **es** Español: `Impresión`
- **fr** Français: `Impression`
- **de** Deutsch: `Druck`
- **it** Italiano: `Stampa`
- **pt** Português: `Impressão`
- **nl** Nederlands: `Druk`
- **pl** Polski: `Druk`
- **ru** Русский: `Печать`
- **tr** Türkçe: `Baskı`
- **ar** العربية: `الطباعة`
- **hi** हिन्दी: `प्रिंट`
- **mr** मराठी: `प्रिंट`
- **ja** 日本語: `印刷`
- **zh-Hans** 简体中文: `印刷`

### `bv.ebook`

- **en** (source, Claude's): E-book
- **es** Español: `Libro electrónico`
- **fr** Français: `Livre numérique`
- **de** Deutsch: `E-Book`
- **it** Italiano: `E-book`
- **pt** Português: `Livro eletrónico`
- **nl** Nederlands: `E-boek`
- **pl** Polski: `E-book`
- **ru** Русский: `Электронная книга`
- **tr** Türkçe: `E-kitap`
- **ar** العربية: `الكتاب الإلكتروني`
- **hi** हिन्दी: `ई-बुक`
- **mr** मराठी: `ई-बुक`
- **ja** 日本語: `電子書籍`
- **zh-Hans** 简体中文: `电子书`

### `bv.printTip`

- **en** (source, Claude's): Turn the print pages (M)
- **es** Español: `Pasar las páginas impresas (M)`
- **fr** Français: `Tourner les pages imprimées (M)`
- **de** Deutsch: `Die Druckseiten umblättern (M)`
- **it** Italiano: `Sfogliare le pagine di stampa (M)`
- **pt** Português: `Folhear as páginas impressas (M)`
- **nl** Nederlands: `De drukpagina’s omslaan (M)`
- **pl** Polski: `Przewracanie stron druku (M)`
- **ru** Русский: `Листать страницы печати (M)`
- **tr** Türkçe: `Baskı sayfalarını çevir (M)`
- **ar** العربية: `تقليب صفحات الطباعة (M)`
- **hi** हिन्दी: `प्रिंट के पेज पलटें (M)`
- **mr** मराठी: `प्रिंटची पाने उलटा (M)`
- **ja** 日本語: `印刷ページをめくる (M)`
- **zh-Hans** 简体中文: `翻阅印刷页面 (M)`

### `bv.ebookTip`

- **en** (source, Claude's): Read the whole book as an e-book (M)
- **es** Español: `Leer el libro entero como libro electrónico (M)`
- **fr** Français: `Lire tout le livre en livre numérique (M)`
- **de** Deutsch: `Das ganze Buch als E-Book lesen (M)`
- **it** Italiano: `Leggere tutto il libro come e-book (M)`
- **pt** Português: `Ler o livro inteiro como livro eletrónico (M)`
- **nl** Nederlands: `Het hele boek als e-boek lezen (M)`
- **pl** Polski: `Czytanie całej książki jako e-booka (M)`
- **ru** Русский: `Читать всю книгу как электронную (M)`
- **tr** Türkçe: `Kitabın tamamını e-kitap olarak oku (M)`
- **ar** العربية: `قراءة الكتاب كله كتابًا إلكترونيًا (M)`
- **hi** हिन्दी: `पूरी किताब ई-बुक की तरह पढ़ें (M)`
- **mr** मराठी: `संपूर्ण पुस्तक ई-बुकसारखे वाचा (M)`
- **ja** 日本語: `本全体を電子書籍として読む (M)`
- **zh-Hans** 简体中文: `以电子书阅读整本书 (M)`

### `bv.view`

- **en** (source, Claude's): View
- **es** Español: `Vista`
- **fr** Français: `Affichage`
- **de** Deutsch: `Ansicht`
- **it** Italiano: `Vista`
- **pt** Português: `Vista`
- **nl** Nederlands: `Weergave`
- **pl** Polski: `Widok`
- **ru** Русский: `Вид`
- **tr** Türkçe: `Görünüm`
- **ar** العربية: `العرض`
- **hi** हिन्दी: `व्यू`
- **mr** मराठी: `दृश्य`
- **ja** 日本語: `表示`
- **zh-Hans** 简体中文: `视图`

### `bv.smaller`

- **en** (source, Claude's): Smaller type
- **es** Español: `Letra más pequeña`
- **fr** Français: `Texte plus petit`
- **de** Deutsch: `Kleinere Schrift`
- **it** Italiano: `Testo più piccolo`
- **pt** Português: `Letra mais pequena`
- **nl** Nederlands: `Kleinere letter`
- **pl** Polski: `Mniejsze litery`
- **ru** Русский: `Мельче`
- **tr** Türkçe: `Daha küçük yazı`
- **ar** العربية: `خط أصغر`
- **hi** हिन्दी: `छोटे अक्षर`
- **mr** मराठी: `लहान अक्षरे`
- **ja** 日本語: `文字を小さく`
- **zh-Hans** 简体中文: `字号缩小`

### `bv.larger`

- **en** (source, Claude's): Larger type
- **es** Español: `Letra más grande`
- **fr** Français: `Texte plus grand`
- **de** Deutsch: `Größere Schrift`
- **it** Italiano: `Testo più grande`
- **pt** Português: `Letra maior`
- **nl** Nederlands: `Grotere letter`
- **pl** Polski: `Większe litery`
- **ru** Русский: `Крупнее`
- **tr** Türkçe: `Daha büyük yazı`
- **ar** العربية: `خط أكبر`
- **hi** हिन्दी: `बड़े अक्षर`
- **mr** मराठी: `मोठी अक्षरे`
- **ja** 日本語: `文字を大きく`
- **zh-Hans** 简体中文: `字号放大`

### `bv.contents`

- **en** (source, Claude's): Contents
- **es** Español: `Índice`
- **fr** Français: `Table des matières`
- **de** Deutsch: `Inhalt`
- **it** Italiano: `Indice`
- **pt** Português: `Índice`
- **nl** Nederlands: `Inhoud`
- **pl** Polski: `Spis treści`
- **ru** Русский: `Содержание`
- **tr** Türkçe: `İçindekiler`
- **ar** العربية: `المحتويات`
- **hi** हिन्दी: `विषय-सूची`
- **mr** मराठी: `अनुक्रमणिका`
- **ja** 日本語: `目次`
- **zh-Hans** 简体中文: `目录`

### `bv.contentsTip`

- **en** (source, Claude's): Contents (C)
- **es** Español: `Índice (C)`
- **fr** Français: `Table des matières (C)`
- **de** Deutsch: `Inhalt (C)`
- **it** Italiano: `Indice (C)`
- **pt** Português: `Índice (C)`
- **nl** Nederlands: `Inhoud (C)`
- **pl** Polski: `Spis treści (C)`
- **ru** Русский: `Содержание (C)`
- **tr** Türkçe: `İçindekiler (C)`
- **ar** العربية: `المحتويات (C)`
- **hi** हिन्दी: `विषय-सूची (C)`
- **mr** मराठी: `अनुक्रमणिका (C)`
- **ja** 日本語: `目次 (C)`
- **zh-Hans** 简体中文: `目录 (C)`

### `bv.theme`

- **en** (source, Claude's): Paper or Candlelight
- **es** Español: `Papel o Luz de vela`
- **fr** Français: `Papier ou Chandelle`
- **de** Deutsch: `Papier oder Kerzenlicht`
- **it** Italiano: `Carta o Lume di candela`
- **pt** Português: `Papel ou Luz de vela`
- **nl** Nederlands: `Papier of Kaarslicht`
- **pl** Polski: `Papier lub Blask świec`
- **ru** Русский: `Бумага или При свечах`
- **tr** Türkçe: `Kâğıt ya da Mum ışığı`
- **ar** العربية: `الورق أو ضوء الشموع`
- **hi** हिन्दी: `कागज़ या मोमबत्ती की रोशनी`
- **mr** मराठी: `कागद किंवा मेणबत्ती`
- **ja** 日本語: `ペーパーまたはキャンドルライト`
- **zh-Hans** 简体中文: `纸面或烛光`

### `bv.full`

- **en** (source, Claude's): Full screen (F)
- **es** Español: `Pantalla completa (F)`
- **fr** Français: `Plein écran (F)`
- **de** Deutsch: `Vollbild (F)`
- **it** Italiano: `Schermo intero (F)`
- **pt** Português: `Ecrã inteiro (F)`
- **nl** Nederlands: `Volledig scherm (F)`
- **pl** Polski: `Pełny ekran (F)`
- **ru** Русский: `Во весь экран (F)`
- **tr** Türkçe: `Tam ekran (F)`
- **ar** العربية: `ملء الشاشة (F)`
- **hi** हिन्दी: `पूरी स्क्रीन (F)`
- **mr** मराठी: `पूर्ण स्क्रीन (F)`
- **ja** 日本語: `全画面表示 (F)`
- **zh-Hans** 简体中文: `全屏 (F)`

### `bv.prev`

- **en** (source, Claude's): Previous page
- **es** Español: `Página anterior`
- **fr** Français: `Page précédente`
- **de** Deutsch: `Vorige Seite`
- **it** Italiano: `Pagina precedente`
- **pt** Português: `Página anterior`
- **nl** Nederlands: `Vorige pagina`
- **pl** Polski: `Poprzednia strona`
- **ru** Русский: `Предыдущая страница`
- **tr** Türkçe: `Önceki sayfa`
- **ar** العربية: `الصفحة السابقة`
- **hi** हिन्दी: `पिछला पेज`
- **mr** मराठी: `मागील पान`
- **ja** 日本語: `前のページ`
- **zh-Hans** 简体中文: `上一页`

### `bv.next`

- **en** (source, Claude's): Next page
- **es** Español: `Página siguiente`
- **fr** Français: `Page suivante`
- **de** Deutsch: `Nächste Seite`
- **it** Italiano: `Pagina successiva`
- **pt** Português: `Página seguinte`
- **nl** Nederlands: `Volgende pagina`
- **pl** Polski: `Następna strona`
- **ru** Русский: `Следующая страница`
- **tr** Türkçe: `Sonraki sayfa`
- **ar** العربية: `الصفحة التالية`
- **hi** हिन्दी: `अगला पेज`
- **mr** मराठी: `पुढील पान`
- **ja** 日本語: `次のページ`
- **zh-Hans** 简体中文: `下一页`

### `bv.position`

- **en** (source, Claude's): Position in the book
- **es** Español: `Posición en el libro`
- **fr** Français: `Position dans le livre`
- **de** Deutsch: `Stelle im Buch`
- **it** Italiano: `Posizione nel libro`
- **pt** Português: `Posição no livro`
- **nl** Nederlands: `Plaats in het boek`
- **pl** Polski: `Miejsce w książce`
- **ru** Русский: `Место в книге`
- **tr** Türkçe: `Kitaptaki yer`
- **ar** العربية: `الموضع في الكتاب`
- **hi** हिन्दी: `किताब में जगह`
- **mr** मराठी: `पुस्तकातील जागा`
- **ja** 日本語: `本の中の位置`
- **zh-Hans** 简体中文: `在书中的位置`

### `bv.openBook`

- **en** (source, Claude's): Open the book
- **es** Español: `Abrir el libro`
- **fr** Français: `Ouvrir le livre`
- **de** Deutsch: `Das Buch öffnen`
- **it** Italiano: `Apri il libro`
- **pt** Português: `Abrir o livro`
- **nl** Nederlands: `Het boek openen`
- **pl** Polski: `Otwórz książkę`
- **ru** Русский: `Открыть книгу`
- **tr** Türkçe: `Kitabı aç`
- **ar** العربية: `افتح الكتاب`
- **hi** हिन्दी: `किताब खोलें`
- **mr** मराठी: `पुस्तक उघडा`
- **ja** 日本語: `本を開く`
- **zh-Hans** 简体中文: `打开书`

### `bv.pagesAria`

- **en** (source, Claude's): The open book. The arrow keys turn the pages; drag a page edge to turn it by hand.
- **es** Español: `El libro abierto. Las flechas pasan las páginas; arrastra el borde de una página para pasarla a mano.`
- **fr** Français: `Le livre ouvert. Les flèches tournent les pages ; faites glisser le bord d’une page pour la tourner à la main.`
- **de** Deutsch: `Das offene Buch. Die Pfeiltasten blättern um; ziehen Sie eine Seitenkante, um von Hand umzublättern.`
- **it** Italiano: `Il libro aperto. Le frecce girano le pagine; trascina il bordo di una pagina per girarla a mano.`
- **pt** Português: `O livro aberto. As setas viram as páginas; arraste a margem de uma página para a virar à mão.`
- **nl** Nederlands: `Het open boek. De pijltjestoetsen slaan de pagina’s om; sleep een paginarand om met de hand om te slaan.`
- **pl** Polski: `Otwarta książka. Strzałki przewracają strony; przeciągnij brzeg strony, aby przewrócić ją ręcznie.`
- **ru** Русский: `Открытая книга. Стрелки листают страницы; потяните за край страницы, чтобы перевернуть её рукой.`
- **tr** Türkçe: `Açık kitap. Ok tuşları sayfaları çevirir; elle çevirmek için bir sayfa kenarını sürükleyin.`
- **ar** العربية: `الكتاب مفتوحًا. مفاتيح الأسهم تقلّب الصفحات؛ اسحب حافة صفحة لتقلبها بيدك.`
- **hi** हिन्दी: `खुली किताब। तीर वाली कुंजियाँ पेज पलटती हैं; हाथ से पलटने के लिए पेज का किनारा खींचें।`
- **mr** मराठी: `उघडलेले पुस्तक. बाणाच्या कळा पाने उलटतात; हाताने उलटण्यासाठी पानाची कड ओढा.`
- **ja** 日本語: `開いた本。矢印キーでページをめくります。ページの端をドラッグすると手でめくれます。`
- **zh-Hans** 简体中文: `打开的书。方向键翻页；拖动页边可用手翻页。`

### `bv.reader`

- **en** (source, Claude's): The book as an e-book. The arrow keys turn the pages; tap or drag to turn them by hand.
- **es** Español: `El libro como libro electrónico. Las flechas pasan las páginas; toca o arrastra para pasarlas a mano.`
- **fr** Français: `Le livre en livre numérique. Les flèches tournent les pages ; touchez ou faites glisser pour les tourner à la main.`
- **de** Deutsch: `Das Buch als E-Book. Die Pfeiltasten blättern um; tippen oder ziehen Sie, um von Hand umzublättern.`
- **it** Italiano: `Il libro come e-book. Le frecce girano le pagine; tocca o trascina per girarle a mano.`
- **pt** Português: `O livro como livro eletrónico. As setas viram as páginas; toque ou arraste para as virar à mão.`
- **nl** Nederlands: `Het boek als e-boek. De pijltjestoetsen slaan de pagina’s om; tik of sleep om met de hand om te slaan.`
- **pl** Polski: `Książka jako e-book. Strzałki przewracają strony; dotknij lub przeciągnij, aby przewrócić je ręcznie.`
- **ru** Русский: `Книга как электронная. Стрелки листают страницы; коснитесь или потяните, чтобы листать рукой.`
- **tr** Türkçe: `E-kitap olarak kitap. Ok tuşları sayfaları çevirir; elle çevirmek için dokunun ya da sürükleyin.`
- **ar** العربية: `الكتاب كتابًا إلكترونيًا. مفاتيح الأسهم تقلّب الصفحات؛ انقر أو اسحب لتقلبها بيدك.`
- **hi** हिन्दी: `ई-बुक के रूप में किताब। तीर वाली कुंजियाँ पेज पलटती हैं; हाथ से पलटने के लिए टैप करें या खींचें।`
- **mr** मराठी: `ई-बुकच्या रूपातील पुस्तक. बाणाच्या कळा पाने उलटतात; हाताने उलटण्यासाठी टॅप करा किंवा ओढा.`
- **ja** 日本語: `電子書籍としての本。矢印キーでページをめくります。タップまたはドラッグで手でめくれます。`
- **zh-Hans** 简体中文: `电子书形式的书。方向键翻页；点按或拖动可用手翻页。`

### `bv.hintCover`

- **en** (source, Claude's): Click the cover, or press →, to open the book
- **es** Español: `Haz clic en la cubierta, o pulsa →, para abrir el libro`
- **fr** Français: `Cliquez sur la couverture, ou appuyez sur →, pour ouvrir le livre`
- **de** Deutsch: `Klicken Sie auf den Einband oder drücken Sie →, um das Buch zu öffnen`
- **it** Italiano: `Fai clic sulla copertina, o premi →, per aprire il libro`
- **pt** Português: `Clique na capa, ou prima →, para abrir o livro`
- **nl** Nederlands: `Klik op het omslag, of druk op →, om het boek te openen`
- **pl** Polski: `Kliknij okładkę lub naciśnij →, aby otworzyć książkę`
- **ru** Русский: `Нажмите на обложку или клавишу →, чтобы открыть книгу`
- **tr** Türkçe: `Kitabı açmak için kapağa tıklayın ya da → tuşuna basın`
- **ar** العربية: `انقر الغلاف، أو اضغط →، لتفتح الكتاب`
- **hi** हिन्दी: `किताब खोलने के लिए कवर पर क्लिक करें, या → दबाएँ`
- **mr** मराठी: `पुस्तक उघडण्यासाठी मुखपृष्ठावर क्लिक करा, किंवा → दाबा`
- **ja** 日本語: `表紙をクリックするか → を押して本を開きます`
- **zh-Hans** 简体中文: `点击封面或按 → 打开书`

### `bv.hintOpen`

- **en** (source, Claude's): Drag a page corner, click a page edge, or use ← →
- **es** Español: `Arrastra una esquina, haz clic en el borde de una página o usa ← →`
- **fr** Français: `Faites glisser un coin, cliquez sur le bord d’une page ou utilisez ← →`
- **de** Deutsch: `Ziehen Sie eine Ecke, klicken Sie auf eine Seitenkante oder nutzen Sie ← →`
- **it** Italiano: `Trascina un angolo, fai clic sul bordo di una pagina o usa ← →`
- **pt** Português: `Arraste um canto, clique na margem de uma página ou use ← →`
- **nl** Nederlands: `Sleep een hoek, klik op een paginarand of gebruik ← →`
- **pl** Polski: `Przeciągnij róg, kliknij brzeg strony lub użyj ← →`
- **ru** Русский: `Потяните за уголок, нажмите на край страницы или используйте ← →`
- **tr** Türkçe: `Bir köşeyi sürükleyin, bir sayfa kenarına tıklayın ya da ← → kullanın`
- **ar** العربية: `اسحب زاوية صفحة، أو انقر حافتها، أو استخدم ← →`
- **hi** हिन्दी: `पेज का कोना खींचें, पेज के किनारे पर क्लिक करें, या ← → इस्तेमाल करें`
- **mr** मराठी: `पानाचा कोपरा ओढा, पानाच्या कडेवर क्लिक करा, किंवा ← → वापरा`
- **ja** 日本語: `ページの角をドラッグするか、ページの端をクリックするか、← → を使います`
- **zh-Hans** 简体中文: `拖动页角、点击页边，或使用 ← →`

### `bv.coverPos`

- **en** (source, Claude's): Cover · {n} page
- **es** Español: `Cubierta · {n} página`
- **fr** Français: `Couverture · {n} page`
- **de** Deutsch: `Einband · {n} Seite`
- **it** Italiano: `Copertina · {n} pagina`
- **pt** Português: `Capa · {n} página`
- **nl** Nederlands: `Omslag · {n} pagina`
- **pl** Polski: `Okładka · {n} strona`
- **ru** Русский: `Обложка · {n} страница`
- **tr** Türkçe: `Kapak · {n} sayfa`
- **ar** العربية: `الغلاف · {n} صفحة`
- **hi** हिन्दी: `कवर · {n} पेज`
- **mr** मराठी: `मुखपृष्ठ · {n} पान`
- **ja** 日本語: `表紙 · 全 {n} ページ`
- **zh-Hans** 简体中文: `封面 · 共 {n} 页`

### `bv.coverPosPlural`

- **en** (source, Claude's): Cover · {n} pages
- **es** Español: `Cubierta · {n} páginas`
- **fr** Français: `Couverture · {n} pages`
- **de** Deutsch: `Einband · {n} Seiten`
- **it** Italiano: `Copertina · {n} pagine`
- **pt** Português: `Capa · {n} páginas`
- **nl** Nederlands: `Omslag · {n} pagina’s`
- **pl** Polski: `Okładka · stron: {n}`
- **ru** Русский: `Обложка · страниц: {n}`
- **tr** Türkçe: `Kapak · {n} sayfa`
- **ar** العربية: `الغلاف · {n} صفحات`
- **hi** हिन्दी: `कवर · {n} पेज`
- **mr** मराठी: `मुखपृष्ठ · {n} पाने`
- **ja** 日本語: `表紙 · 全 {n} ページ`
- **zh-Hans** 简体中文: `封面 · 共 {n} 页`

### `bv.byline`

- **en** (source, Claude's): {title} — {author}
- **es** Español: `{title} — {author}`
- **fr** Français: `{title} — {author}`
- **de** Deutsch: `{title} — {author}`
- **it** Italiano: `{title} — {author}`
- **pt** Português: `{title} — {author}`
- **nl** Nederlands: `{title} — {author}`
- **pl** Polski: `{title} — {author}`
- **ru** Русский: `{title} — {author}`
- **tr** Türkçe: `{title} — {author}`
- **ar** العربية: `{title} — {author}`
- **hi** हिन्दी: `{title} — {author}`
- **mr** मराठी: `{title} — {author}`
- **ja** 日本語: `{title} — {author}`
- **zh-Hans** 简体中文: `{title} — {author}`

### `bv.pp`

- **en** (source, Claude's): pp. {a}–{b} of {n}
- **es** Español: `págs. {a}–{b} de {n}`
- **fr** Français: `p. {a}–{b} sur {n}`
- **de** Deutsch: `S. {a}–{b} von {n}`
- **it** Italiano: `pp. {a}–{b} di {n}`
- **pt** Português: `pp. {a}–{b} de {n}`
- **nl** Nederlands: `p. {a}–{b} van {n}`
- **pl** Polski: `s. {a}–{b} z {n}`
- **ru** Русский: `с. {a}–{b} из {n}`
- **tr** Türkçe: `s. {a}–{b} / {n}`
- **ar** العربية: `ص {a}–{b} من {n}`
- **hi** हिन्दी: `{n} में से पेज {a}–{b}`
- **mr** मराठी: `{n} पैकी पाने {a}–{b}`
- **ja** 日本語: `{a}–{b} ページ / 全 {n} ページ`
- **zh-Hans** 简体中文: `第 {a}–{b} 页，共 {n} 页`

### `bv.p`

- **en** (source, Claude's): p. {a} of {n}
- **es** Español: `pág. {a} de {n}`
- **fr** Français: `p. {a} sur {n}`
- **de** Deutsch: `S. {a} von {n}`
- **it** Italiano: `p. {a} di {n}`
- **pt** Português: `p. {a} de {n}`
- **nl** Nederlands: `p. {a} van {n}`
- **pl** Polski: `s. {a} z {n}`
- **ru** Русский: `с. {a} из {n}`
- **tr** Türkçe: `s. {a} / {n}`
- **ar** العربية: `ص {a} من {n}`
- **hi** हिन्दी: `{n} में से पेज {a}`
- **mr** मराठी: `{n} पैकी पान {a}`
- **ja** 日本語: `{a} ページ / 全 {n} ページ`
- **zh-Hans** 简体中文: `第 {a} 页，共 {n} 页`

### `bv.pct`

- **en** (source, Claude's): {p}%
- **es** Español: `{p} %`
- **fr** Français: `{p} %`
- **de** Deutsch: `{p} %`
- **it** Italiano: `{p}%`
- **pt** Português: `{p}%`
- **nl** Nederlands: `{p}%`
- **pl** Polski: `{p}%`
- **ru** Русский: `{p} %`
- **tr** Türkçe: `%{p}`
- **ar** العربية: `{p}٪`
- **hi** हिन्दी: `{p}%`
- **mr** मराठी: `{p}%`
- **ja** 日本語: `{p}%`
- **zh-Hans** 简体中文: `{p}%`

### `bv.setting`

- **en** (source, Claude's): Setting the pages…
- **es** Español: `Componiendo las páginas…`
- **fr** Français: `Mise en pages…`
- **de** Deutsch: `Die Seiten werden gesetzt …`
- **it** Italiano: `Impaginazione in corso…`
- **pt** Português: `A compor as páginas…`
- **nl** Nederlands: `De pagina’s worden gezet…`
- **pl** Polski: `Składanie stron…`
- **ru** Русский: `Страницы верстаются…`
- **tr** Türkçe: `Sayfalar diziliyor…`
- **ar** العربية: `جارٍ تنضيد الصفحات…`
- **hi** हिन्दी: `पेज जमाए जा रहे हैं…`
- **mr** मराठी: `पाने रचली जात आहेत…`
- **ja** 日本語: `ページを組んでいます…`
- **zh-Hans** 简体中文: `正在排版页面…`

### `bv.part`

- **en** (source, Claude's): Part · {title}
- **es** Español: `Parte · {title}`
- **fr** Français: `Partie · {title}`
- **de** Deutsch: `Teil · {title}`
- **it** Italiano: `Parte · {title}`
- **pt** Português: `Parte · {title}`
- **nl** Nederlands: `Deel · {title}`
- **pl** Polski: `Część · {title}`
- **ru** Русский: `Часть · {title}`
- **tr** Türkçe: `Bölüm · {title}`
- **ar** العربية: `الجزء · {title}`
- **hi** हिन्दी: `भाग · {title}`
- **mr** मराठी: `भाग · {title}`
- **ja** 日本語: `部 · {title}`
- **zh-Hans** 简体中文: `部分 · {title}`

## 14. Opening a device book stored by an older build (13 keys, 2026-11-28) — signed off (blanket, 2026-11-30)

> **Status: SIGNED OFF. Blanket sign-off by V, 2026-11-30, not a per-string read.** The drafts are Claude's; no native speaker reviewed them. The "UNSIGNED" and "not approved" wording below is the drafting note as it was written, and is superseded by this line.

Agora Part 0B, Task 6. A book an older build of Beuk keeps on this device opens through a one-time move to the new way of
keeping books (`studio/src/book/migrate.ts`). The studio shows one of two notices while it cannot open the book
(`studio/src/book/BookProvider.tsx`, the dialog `#modalMigrate`): a tab of an older build has the book open (**busy**, with
Try again), or the move's word-for-word check refused the new copy (**failed**, with a backup download). Its keys sit in
`client/index.html` in the `BEUK:local` block, after `local.shelfNewer`, beside the other book-open strings the studio uses
(`local.restored`, `local.backupOpened`); Hindi and Marathi in the `BEUK:ui-hi-mr` block, after `local.shelfNewer` too.
English is the source, given verbatim by the plan (Task 6). **All 14 other languages are UNSIGNED drafts written by Claude by
hand** (no translation service or API was called): not approved, not read by a native speaker.

What each one is:

- `local.migrateBusyTitle` / `local.migrateBusyBody`: the busy notice's title and text.
- `local.migrateBusyRetry`: its one button.
- `local.migrateFailedTitle` / `local.migrateFailedBody`: the failed notice's title and text.
- `local.migrateFailedBackup`: its one button; it downloads the book as the older build stored it, as a backup file.

How the drafts were made:

- The tab is each pack's word in `next.bookReplaced` (pestaña, onglet, Tab, scheda, separador, tabblad, karta, вкладка, sekme,
  علامة تبويب, タブ, 标签页, टैब, टॅब); the device and the backup are each pack's `local.*` words (`local.detailFailed`,
  `local.backup`); "reload" is each pack's `pwa.reload` verb; "Nothing was changed" follows `next.bookReplaced` /
  `next.snapshotGone`; "try again" follows `arcp.offline`.
- "Support" is each pack's `top.support` word (Soporte, Assistance, Support, Assistenza, Apoio, Ondersteuning, Wsparcie,
  Поддержка, Destek, الدعم, サポート, 支持, सहायता, सहाय्य), capitalised where it names the place as the menu does.
- The two buttons take the form of each pack's `local.backup` button: an infinitive in **es**, **fr**, **pt**, **nl**, **de**,
  **ru**, an imperative in **it**, **pl**, **tr**, **hi**, **mr**, a verbal noun in **ar**, a plain verb phrase in **ja** and
  **zh-Hans**.
- Address forms as each pack's 1.0 strings: *tú* (es), *tu* (it), *vous* (fr), *Sie* (de), the third person (pt-PT), *u* (nl),
  the second person (pl), *вы* (ru), *siz* (tr), the second person (ar), no pronoun (ja), *你* / 请 (zh-Hans), आप (hi), तुम्ही (mr).
- No placeholders; no exclamation marks.

Points worth a look when you read them:

- "Its new way of keeping books on this device": a move between two storage shapes, not a new version of the book. Each draft
  says "way"/"manner" (forma, façon, Art, modo, forma, manier, sposób, способ, yol, طريقة, 方法, 方式, तरीका, पद्धत); if one reads
  as "the book was changed", that is the one to change.
- **tr** `local.migrateBusyBody` says "daha eski bir Beuk sürümüyle" so no case suffix lands on the name Beuk (its vowel
  harmony is not settled in the pack: `arcp.offline` has *Beuk'e*).
- **hi** uses तरीके without a nukta, as `ir.card.looksLede` does; the pack also writes nukta forms elsewhere (शेल्फ़).
- **mr** "send it to support" is *सहाय्य टीमला पाठवा*; `top.support` is *सहाय्य* alone. **hi** is *सहायता टीम को भेजें* on the same
  pattern.
- **ja** `local.migrateFailedBody` ends "原因を調べます" (we will look into the cause) for "so we can find out why".

### `local.migrateBusyTitle`

- **en** (source): This book is open in another tab
- **es** Español: `Este libro está abierto en otra pestaña`
- **fr** Français: `Ce livre est ouvert dans un autre onglet`
- **de** Deutsch: `Dieses Buch ist in einem anderen Tab geöffnet`
- **it** Italiano: `Questo libro è aperto in un’altra scheda`
- **pt** Português: `Este livro está aberto noutro separador`
- **nl** Nederlands: `Dit boek is geopend in een ander tabblad`
- **pl** Polski: `Ta książka jest otwarta w innej karcie`
- **ru** Русский: `Эта книга открыта в другой вкладке`
- **tr** Türkçe: `Bu kitap başka bir sekmede açık`
- **ar** العربية: `هذا الكتاب مفتوح في علامة تبويب أخرى`
- **ja** 日本語: `この本は別のタブで開かれています`
- **zh-Hans** 简体中文: `这本书已在另一个标签页中打开`
- **hi** हिन्दी: `यह किताब दूसरे टैब में खुली है`
- **mr** मराठी: `हे पुस्तक दुसऱ्या टॅबमध्ये उघडलेले आहे`

### `local.migrateBusyBody`

- **en** (source): Another tab has this book open in an older version of Beuk. Reload or close that tab, then try again here. Nothing has been changed.
- **es** Español: `Otra pestaña tiene este libro abierto en una versión anterior de Beuk. Recarga o cierra esa pestaña y vuelve a intentarlo aquí. No se ha cambiado nada.`
- **fr** Français: `Un autre onglet a ouvert ce livre dans une version plus ancienne de Beuk. Rechargez ou fermez cet onglet, puis réessayez ici. Rien n’a été modifié.`
- **de** Deutsch: `In einem anderen Tab ist dieses Buch in einer älteren Version von Beuk geöffnet. Laden Sie diesen Tab neu oder schließen Sie ihn, und versuchen Sie es dann hier erneut. Es wurde nichts geändert.`
- **it** Italiano: `Un’altra scheda ha aperto questo libro in una versione precedente di Beuk. Ricarica o chiudi quella scheda, poi riprova qui. Non è stato cambiato nulla.`
- **pt** Português: `Outro separador tem este livro aberto numa versão anterior do Beuk. Recarregue ou feche esse separador e depois tente novamente aqui. Nada foi alterado.`
- **nl** Nederlands: `In een ander tabblad is dit boek geopend in een oudere versie van Beuk. Laad dat tabblad opnieuw of sluit het, en probeer het daarna hier opnieuw. Er is niets gewijzigd.`
- **pl** Polski: `W innej karcie ta książka jest otwarta w starszej wersji Beuk. Wczytaj ponownie lub zamknij tamtą kartę, a potem spróbuj ponownie tutaj. Nic nie zostało zmienione.`
- **ru** Русский: `В другой вкладке эта книга открыта в более старой версии Beuk. Перезагрузите или закройте ту вкладку, а затем попробуйте ещё раз здесь. Ничего не изменено.`
- **tr** Türkçe: `Bu kitap başka bir sekmede, daha eski bir Beuk sürümüyle açık. O sekmeyi yeniden yükleyin ya da kapatın, sonra burada yeniden deneyin. Hiçbir şey değiştirilmedi.`
- **ar** العربية: `هذا الكتاب مفتوح في علامة تبويب أخرى بإصدار أقدم من Beuk. أعِد تحميل علامة التبويب تلك أو أغلقها، ثم حاول مرة أخرى هنا. لم يتغيّر شيء.`
- **ja** 日本語: `別のタブで、この本が古いバージョンの Beuk で開かれています。そのタブを再読み込みするか閉じてから、ここでもう一度お試しください。何も変更していません。`
- **zh-Hans** 简体中文: `另一个标签页正用旧版 Beuk 打开这本书。请重新加载或关闭那个标签页，然后在这里重试。什么都没有更改。`
- **hi** हिन्दी: `दूसरे टैब में यह किताब Beuk के पुराने संस्करण में खुली है। उस टैब को फिर से लोड करें या बंद करें, फिर यहाँ दोबारा कोशिश करें। कुछ नहीं बदला गया।`
- **mr** मराठी: `दुसऱ्या टॅबमध्ये हे पुस्तक Beuk च्या जुन्या आवृत्तीत उघडलेले आहे. तो टॅब पुन्हा लोड करा किंवा बंद करा, मग इथे पुन्हा प्रयत्न करा. काहीही बदलले नाही.`

### `local.migrateBusyRetry`

- **en** (source): Try again
- **es** Español: `Reintentar`
- **fr** Français: `Réessayer`
- **de** Deutsch: `Erneut versuchen`
- **it** Italiano: `Riprova`
- **pt** Português: `Tentar novamente`
- **nl** Nederlands: `Opnieuw proberen`
- **pl** Polski: `Spróbuj ponownie`
- **ru** Русский: `Попробовать ещё раз`
- **tr** Türkçe: `Yeniden dene`
- **ar** العربية: `إعادة المحاولة`
- **ja** 日本語: `もう一度試す`
- **zh-Hans** 简体中文: `重试`
- **hi** हिन्दी: `फिर से कोशिश करें`
- **mr** मराठी: `पुन्हा प्रयत्न करा`

### `local.migrateFailedTitle`

- **en** (source): This book could not be updated on this device
- **es** Español: `Este libro no se pudo actualizar en este dispositivo`
- **fr** Français: `Ce livre n’a pas pu être mis à jour sur cet appareil`
- **de** Deutsch: `Dieses Buch konnte auf diesem Gerät nicht aktualisiert werden`
- **it** Italiano: `Non è stato possibile aggiornare questo libro su questo dispositivo`
- **pt** Português: `Não foi possível atualizar este livro neste dispositivo`
- **nl** Nederlands: `Dit boek kon op dit apparaat niet worden bijgewerkt`
- **pl** Polski: `Nie udało się zaktualizować tej książki na tym urządzeniu`
- **ru** Русский: `Не удалось обновить эту книгу на этом устройстве`
- **tr** Türkçe: `Bu kitap bu cihazda güncellenemedi`
- **ar** العربية: `تعذّر تحديث هذا الكتاب على هذا الجهاز`
- **ja** 日本語: `このデバイスでこの本を更新できませんでした`
- **zh-Hans** 简体中文: `无法在这台设备上更新这本书`
- **hi** हिन्दी: `इस डिवाइस पर यह किताब अपडेट नहीं हो सकी`
- **mr** मराठी: `या डिव्हाइसवर हे पुस्तक अपडेट होऊ शकले नाही`

### `local.migrateFailedBody`

- **en** (source): Beuk could not move this book to its new way of keeping books on this device. Nothing was changed: the book is as it was. Download a backup and send it to support so we can find out why.
- **es** Español: `Beuk no pudo pasar este libro a su nueva forma de guardar los libros en este dispositivo. No se cambió nada: el libro está como estaba. Descarga una copia de seguridad y envíala a Soporte para que podamos averiguar por qué.`
- **fr** Français: `Beuk n’a pas pu faire passer ce livre à sa nouvelle façon de conserver les livres sur cet appareil. Rien n’a été modifié : le livre est tel qu’il était. Téléchargez une sauvegarde et envoyez-la à l’Assistance pour que nous puissions comprendre pourquoi.`
- **de** Deutsch: `Beuk konnte dieses Buch nicht auf seine neue Art umstellen, Bücher auf diesem Gerät aufzubewahren. Es wurde nichts geändert: Das Buch ist so, wie es war. Laden Sie eine Sicherung herunter und schicken Sie sie an den Support, damit wir herausfinden können, warum.`
- **it** Italiano: `Beuk non è riuscito a passare questo libro al suo nuovo modo di conservare i libri su questo dispositivo. Non è stato cambiato nulla: il libro è com’era. Scarica un backup e invialo all’Assistenza, così possiamo capire perché.`
- **pt** Português: `O Beuk não conseguiu passar este livro para a sua nova forma de guardar livros neste dispositivo. Nada foi alterado: o livro está como estava. Descarregue uma cópia de segurança e envie-a ao Apoio para podermos perceber porquê.`
- **nl** Nederlands: `Beuk kon dit boek niet overzetten naar de nieuwe manier waarop het boeken op dit apparaat bewaart. Er is niets gewijzigd: het boek is zoals het was. Download een back-up en stuur die naar Ondersteuning, zodat we kunnen uitzoeken waarom.`
- **pl** Polski: `Beuk nie mógł przenieść tej książki na nowy sposób przechowywania książek na tym urządzeniu. Nic nie zostało zmienione: książka jest taka, jak była. Pobierz kopię zapasową i wyślij ją do Wsparcia, abyśmy mogli ustalić przyczynę.`
- **ru** Русский: `Beuk не смог перевести эту книгу на новый способ хранения книг на этом устройстве. Ничего не изменено: книга осталась такой, какой была. Скачайте резервную копию и отправьте её в Поддержку, чтобы мы могли выяснить причину.`
- **tr** Türkçe: `Beuk bu kitabı, kitapları bu cihazda saklamanın yeni yoluna taşıyamadı. Hiçbir şey değiştirilmedi: kitap olduğu gibi duruyor. Bir yedek indirin ve nedenini bulabilmemiz için Destek ekibine gönderin.`
- **ar** العربية: `تعذّر على Beuk نقل هذا الكتاب إلى طريقته الجديدة في حفظ الكتب على هذا الجهاز. لم يتغيّر شيء: الكتاب كما كان. نزّل نسخة احتياطية وأرسلها إلى الدعم لنعرف السبب.`
- **ja** 日本語: `Beuk は、このデバイスで本を保存する新しい方法にこの本を移せませんでした。何も変更していません。本は元のままです。バックアップをダウンロードしてサポートに送ってください。原因を調べます。`
- **zh-Hans** 简体中文: `Beuk 未能把这本书转到它在这台设备上保存书的新方式。什么都没有更改：这本书保持原样。请下载一份备份并发给支持团队，以便我们查明原因。`
- **hi** हिन्दी: `Beuk इस किताब को इस डिवाइस पर किताबें रखने के अपने नए तरीके में नहीं ले जा सका। कुछ नहीं बदला गया: किताब जैसी थी, वैसी ही है। एक बैकअप डाउनलोड करें और उसे सहायता टीम को भेजें, ताकि हम कारण पता कर सकें।`
- **mr** मराठी: `Beuk हे पुस्तक या डिव्हाइसवर पुस्तके ठेवण्याच्या त्याच्या नव्या पद्धतीत नेऊ शकले नाही. काहीही बदलले नाही: पुस्तक होते तसेच आहे. एक बॅकअप डाउनलोड करा आणि तो सहाय्य टीमला पाठवा, म्हणजे आम्हाला कारण शोधता येईल.`

### `local.migrateFailedBackup`

- **en** (source): Download a backup
- **es** Español: `Descargar una copia de seguridad`
- **fr** Français: `Télécharger une sauvegarde`
- **de** Deutsch: `Sicherung herunterladen`
- **it** Italiano: `Scarica un backup`
- **pt** Português: `Descarregar uma cópia de segurança`
- **nl** Nederlands: `Back-up downloaden`
- **pl** Polski: `Pobierz kopię zapasową`
- **ru** Русский: `Скачать резервную копию`
- **tr** Türkçe: `Yedek indir`
- **ar** العربية: `تنزيل نسخة احتياطية`
- **ja** 日本語: `バックアップをダウンロード`
- **zh-Hans** 简体中文: `下载备份`
- **hi** हिन्दी: `बैकअप डाउनलोड करें`
- **mr** मराठी: `बॅकअप डाउनलोड करा`

### Fix round 1: 3 more keys (2026-11-28)

Added by Task 6's fix round 1 (controller rulings R23, R25, R26), in the same places as the 6 above (`BEUK:local` after
`local.migrateFailedBackup`; `BEUK:ui-hi-mr` likewise). English is the controller's wording. **All 14 other languages
are UNSIGNED drafts written by Claude by hand.**

- `local.migrateClose`: the third button of both notices; the book is set aside for this session (untouched) and the
  desk becomes usable.
- `local.movedEditedOld`: a toast after a book opens, when the copy kept for an older build was edited after the move.
- `local.movedDownloadCopy`: that toast's button (a backup of the old copy), and the failed notice's download button when
  the old book could not be exported at all (then the file is the stored generation itself, `.beuk-device-copy.json`).

Points worth a look:

- "After it moved": each draft names the move the way the failed body does (es *pasar a la nueva forma de guardarse*, fr
  *son passage à la nouvelle façon de le conserver*, de *Umstellung*, it *passaggio al nuovo modo*, pt *passar para a
  nova forma*, nl *overzetten*, pl *przeniesieniu*, ru *перевода на новый способ хранения*, tr *taşındıktan*, ar *نقله*,
  ja *移行*, zh-Hans *转换*, hi *नए तरीके में ले जाने*, mr *नव्या पद्धतीत नेल्यानंतर*). The shorter ones (nl, pl, tr, ar,
  ja, zh-Hans) may read as "moved somewhere"; if so, add the "new way of keeping books" phrase.
- "That copy": **de**, **nl**, **pl** and **ru** say *Fassung* / *versie* / *wersja* / *версия* (version), as each pack's
  `local.shelfNewer` names an older copy of a book; the others say copy.
- **hi** says *एडिट किया गया* for "edited", as `hcp.toChapter` does; **mr** *संपादित केले गेले*, as `ir.why.notes`.

#### `local.migrateClose`

- **en** (source): Close this book
- **es** Español: `Cerrar este libro`
- **fr** Français: `Fermer ce livre`
- **de** Deutsch: `Dieses Buch schließen`
- **it** Italiano: `Chiudi questo libro`
- **pt** Português: `Fechar este livro`
- **nl** Nederlands: `Dit boek sluiten`
- **pl** Polski: `Zamknij tę książkę`
- **ru** Русский: `Закрыть эту книгу`
- **tr** Türkçe: `Bu kitabı kapat`
- **ar** العربية: `إغلاق هذا الكتاب`
- **ja** 日本語: `この本を閉じる`
- **zh-Hans** 简体中文: `关闭这本书`
- **hi** हिन्दी: `यह किताब बंद करें`
- **mr** मराठी: `हे पुस्तक बंद करा`

#### `local.movedEditedOld`

- **en** (source): This book was also edited in an older version of Beuk after it moved
- **es** Español: `Este libro también se editó en una versión anterior de Beuk después de pasar a la nueva forma de guardarse`
- **fr** Français: `Ce livre a aussi été modifié dans une version plus ancienne de Beuk après son passage à la nouvelle façon de le conserver`
- **de** Deutsch: `Dieses Buch wurde nach seiner Umstellung auch in einer älteren Version von Beuk bearbeitet`
- **it** Italiano: `Questo libro è stato modificato anche in una versione precedente di Beuk dopo il passaggio al nuovo modo di conservarlo`
- **pt** Português: `Este livro também foi editado numa versão anterior do Beuk depois de passar para a nova forma de o guardar`
- **nl** Nederlands: `Dit boek is na het overzetten ook bewerkt in een oudere versie van Beuk`
- **pl** Polski: `Ta książka była też edytowana w starszej wersji Beuk po przeniesieniu`
- **ru** Русский: `Эту книгу также редактировали в более старой версии Beuk после перевода на новый способ хранения`
- **tr** Türkçe: `Bu kitap taşındıktan sonra daha eski bir Beuk sürümünde de düzenlendi`
- **ar** العربية: `عُدّل هذا الكتاب أيضًا في إصدار أقدم من Beuk بعد نقله`
- **ja** 日本語: `この本は移行後に、古いバージョンの Beuk でも編集されました`
- **zh-Hans** 简体中文: `这本书在转换之后，也在旧版 Beuk 中被编辑过`
- **hi** हिन्दी: `इस किताब को नए तरीके में ले जाने के बाद Beuk के पुराने संस्करण में भी एडिट किया गया`
- **mr** मराठी: `हे पुस्तक नव्या पद्धतीत नेल्यानंतर Beuk च्या जुन्या आवृत्तीतही संपादित केले गेले`

#### `local.movedDownloadCopy`

- **en** (source): Download that copy
- **es** Español: `Descargar esa copia`
- **fr** Français: `Télécharger cette copie`
- **de** Deutsch: `Diese Fassung herunterladen`
- **it** Italiano: `Scarica quella copia`
- **pt** Português: `Descarregar essa cópia`
- **nl** Nederlands: `Die versie downloaden`
- **pl** Polski: `Pobierz tę wersję`
- **ru** Русский: `Скачать эту версию`
- **tr** Türkçe: `O kopyayı indir`
- **ar** العربية: `تنزيل تلك النسخة`
- **ja** 日本語: `そのコピーをダウンロード`
- **zh-Hans** 简体中文: `下载那份副本`
- **hi** हिन्दी: `वह कॉपी डाउनलोड करें`
- **mr** मराठी: `ती प्रत डाउनलोड करा`

### Fix round 2: 1 more key (2026-11-28)

Ruling R29. When the old book cannot be exported at all, the failed notice's download is the stored generation itself
(`.beuk-device-copy.json`), not a backup, and its button reads "Download that copy". The text above the button now says
what the file is. It is a new key, `local.migrateFailedRawBody`, beside `local.migrateFailedBody`, which stays as it was
for a refused check, where the download is a real backup. Its first two sentences repeat `local.migrateFailedBody`'s
drafts word for word. **English is Claude's wording for V to confirm; all 14 other languages are UNSIGNED drafts written
by Claude by hand.**

Points worth a look:

- "Raw copy": es *copia en bruto*, fr *copie brute*, de *Rohkopie*, it *copia grezza*, pt *cópia em bruto*, nl *ruwe
  kopie*, pl *surowa kopia*, ru *необработанная копия*, tr *ham kopya*, ar *نسخة خام*, ja *生のコピー*, zh-Hans *原始副本*,
  hi *कच्ची कॉपी*, mr *कच्ची प्रत*. If a word reads as "damaged", change it.
- "Recover" (support recovers the book): es *recuperar*, fr *récupérer*, de *wiederherstellen*, it *recuperare*, pt
  *recuperar*, nl *herstellen*, pl *odzyskać*, ru *восстановить*, tr *kurtarmak*, ar *استعادة*, ja *復元*, zh-Hans *恢复*, hi
  *वापस लाना*, mr *परत मिळवणे*.

#### `local.migrateFailedRawBody`

- **en** (source): Beuk could not move this book to its new way of keeping books on this device, and could not read it as a book. Nothing was changed: the book is as it was. Download a raw copy of this book, exactly as this device stores it, and send it to support so we can recover it. It is for recovery, not a backup file: Beuk cannot open it as a backup.
- **es** Español: `Beuk no pudo pasar este libro a su nueva forma de guardar los libros en este dispositivo, ni pudo leerlo como libro. No se cambió nada: el libro está como estaba. Descarga una copia en bruto de este libro, tal como lo guarda este dispositivo, y envíala a Soporte para que podamos recuperarlo. Sirve para recuperarlo, no es una copia de seguridad: Beuk no puede abrirla como tal.`
- **fr** Français: `Beuk n’a pas pu faire passer ce livre à sa nouvelle façon de conserver les livres sur cet appareil, ni le lire comme un livre. Rien n’a été modifié : le livre est tel qu’il était. Téléchargez une copie brute de ce livre, telle que cet appareil la conserve, et envoyez-la à l’Assistance pour que nous puissions le récupérer. Elle sert à la récupération, ce n’est pas une sauvegarde : Beuk ne peut pas l’ouvrir comme telle.`
- **de** Deutsch: `Beuk konnte dieses Buch nicht auf seine neue Art umstellen, Bücher auf diesem Gerät aufzubewahren, und konnte es auch nicht als Buch lesen. Es wurde nichts geändert: Das Buch ist so, wie es war. Laden Sie eine Rohkopie dieses Buches herunter, genau so, wie dieses Gerät es speichert, und schicken Sie sie an den Support, damit wir es wiederherstellen können. Sie dient der Wiederherstellung und ist keine Sicherung: Beuk kann sie nicht als Sicherung öffnen.`
- **it** Italiano: `Beuk non è riuscito a passare questo libro al suo nuovo modo di conservare i libri su questo dispositivo, né a leggerlo come libro. Non è stato cambiato nulla: il libro è com’era. Scarica una copia grezza di questo libro, così come questo dispositivo la conserva, e inviala all’Assistenza, così possiamo recuperarlo. Serve al recupero, non è un backup: Beuk non può aprirla come backup.`
- **pt** Português: `O Beuk não conseguiu passar este livro para a sua nova forma de guardar livros neste dispositivo, nem lê-lo como livro. Nada foi alterado: o livro está como estava. Descarregue uma cópia em bruto deste livro, tal como este dispositivo a guarda, e envie-a ao Apoio para podermos recuperá-lo. Serve para recuperação, não é uma cópia de segurança: o Beuk não a consegue abrir como tal.`
- **nl** Nederlands: `Beuk kon dit boek niet overzetten naar de nieuwe manier waarop het boeken op dit apparaat bewaart, en kon het ook niet als boek lezen. Er is niets gewijzigd: het boek is zoals het was. Download een ruwe kopie van dit boek, precies zoals dit apparaat het bewaart, en stuur die naar Ondersteuning, zodat we het kunnen herstellen. Die is bedoeld voor herstel, niet als back-up: Beuk kan haar niet als back-up openen.`
- **pl** Polski: `Beuk nie mógł przenieść tej książki na nowy sposób przechowywania książek na tym urządzeniu ani odczytać jej jako książki. Nic nie zostało zmienione: książka jest taka, jak była. Pobierz surową kopię tej książki, dokładnie w takiej postaci, w jakiej przechowuje ją to urządzenie, i wyślij ją do Wsparcia, abyśmy mogli ją odzyskać. Służy do odzyskania, nie jest kopią zapasową: Beuk nie otworzy jej jako kopii zapasowej.`
- **ru** Русский: `Beuk не смог перевести эту книгу на новый способ хранения книг на этом устройстве и не смог прочитать её как книгу. Ничего не изменено: книга осталась такой, какой была. Скачайте необработанную копию этой книги — в точности такую, какой её хранит это устройство, — и отправьте её в Поддержку, чтобы мы могли её восстановить. Она нужна для восстановления и не является резервной копией: Beuk не может открыть её как резервную копию.`
- **tr** Türkçe: `Beuk bu kitabı, kitapları bu cihazda saklamanın yeni yoluna taşıyamadı ve onu bir kitap olarak da okuyamadı. Hiçbir şey değiştirilmedi: kitap olduğu gibi duruyor. Bu kitabın, bu cihazın sakladığı haliyle ham bir kopyasını indirin ve kurtarabilmemiz için Destek ekibine gönderin. Bu kopya kurtarma içindir, bir yedek değildir: Beuk onu yedek olarak açamaz.`
- **ar** العربية: `تعذّر على Beuk نقل هذا الكتاب إلى طريقته الجديدة في حفظ الكتب على هذا الجهاز، وتعذّرت عليه قراءته ككتاب. لم يتغيّر شيء: الكتاب كما كان. نزّل نسخة خامًا من هذا الكتاب كما يحفظه هذا الجهاز تمامًا، وأرسلها إلى الدعم لنتمكن من استعادته. هذه النسخة للاستعادة وليست نسخة احتياطية: لا يستطيع Beuk فتحها كنسخة احتياطية.`
- **ja** 日本語: `Beuk は、このデバイスで本を保存する新しい方法にこの本を移せず、本として読み込むこともできませんでした。何も変更していません。本は元のままです。このデバイスが保存しているそのままの形で、この本の生のコピーをダウンロードしてサポートに送ってください。復元に使います。これはバックアップではなく、Beuk でバックアップとして開くことはできません。`
- **zh-Hans** 简体中文: `Beuk 未能把这本书转到它在这台设备上保存书的新方式，也无法把它作为一本书读取。什么都没有更改：这本书保持原样。请下载这本书的原始副本（与这台设备保存的完全一样），并发给支持团队，以便我们恢复它。它用于恢复，不是备份文件：Beuk 无法把它作为备份打开。`
- **hi** हिन्दी: `Beuk इस किताब को इस डिवाइस पर किताबें रखने के अपने नए तरीके में नहीं ले जा सका, और न ही इसे किताब की तरह पढ़ सका। कुछ नहीं बदला गया: किताब जैसी थी, वैसी ही है। इस किताब की कच्ची कॉपी, ठीक वैसी जैसी यह डिवाइस उसे रखता है, डाउनलोड करें और सहायता टीम को भेजें, ताकि हम उसे वापस ला सकें। यह वापस लाने के लिए है, बैकअप नहीं: Beuk इसे बैकअप की तरह नहीं खोल सकता।`
- **mr** मराठी: `Beuk हे पुस्तक या डिव्हाइसवर पुस्तके ठेवण्याच्या त्याच्या नव्या पद्धतीत नेऊ शकले नाही, आणि ते पुस्तक म्हणून वाचूही शकले नाही. काहीही बदलले नाही: पुस्तक होते तसेच आहे. हे डिव्हाइस जसे ठेवते तशीच या पुस्तकाची कच्ची प्रत डाउनलोड करा आणि ती सहाय्य टीमला पाठवा, म्हणजे आम्हाला ते परत मिळवता येईल. ही प्रत परत मिळवण्यासाठी आहे, बॅकअप नाही: Beuk ती बॅकअप म्हणून उघडू शकत नाही.`

### Fix round 5: 3 more keys (2026-11-28)

Ruling R33. A book that start-up's background retry moved to the new way of keeping books on its own, behind the book the
writer has open, is told on every load until the writer opens it. The notice is a toast (`studio/src/book/BookProvider.tsx`)
with two buttons: "Open it" (the writer's own open: the book takes the desk and becomes the book that opens first) and
"Not now" (until the next load). The keys sit in the same places as those above (`BEUK:local` after
`local.movedDownloadCopy`; `BEUK:ui-hi-mr` likewise). **English is the controller's wording ("<book title> was moved to
the new format"), with the title in the curly quotes `local.shelfNewer` uses. All 14 other languages are UNSIGNED drafts
written by Claude by hand.**

- `local.movedUnopened`: the toast's text; `{title}` is the book's title (or `misc.untitledBook`).
- `local.movedUnopenedOpen`: its first button.
- `local.movedUnopenedNotNow`: its second button.

Points worth a look:

- **"The new format"** is the controller's English. The other notices of this section say "its new way of keeping books
  on this device". The drafts follow the English: es/it/pt/pl/ru *formato/formatu/формат*, fr/de *format/Format*, nl
  *formaat*, tr *biçim*, ar *التنسيق*, ja *形式*, zh-Hans *格式*, hi *फ़ॉर्मैट*, mr *फॉरमॅट*. V may prefer the longer
  phrase in every language.
- The title's quotes follow each pack's `local.shelfNewer`: « » (es, it, pt, ru, ar; fr with spaces), „ “ (de), „ ” (pl),
  “ ” (en, nl, tr, hi, mr), 『 』 (ja), 《 》 (zh-Hans).
- **ru** starts with *Книга* so the participle *переведена* agrees with a feminine noun whatever the title is.
- **"Not now"** is each pack's `auth.notNow`, word for word.
- **"Open it"** takes the form of each pack's buttons, as in the sections above: an infinitive in es, fr, pt, nl, de and
  ru, an imperative in it, pl, tr, hi and mr, a verbal noun in ar, and a plain verb in ja and zh-Hans.

#### `local.movedUnopened`

- **en** (source): “{title}” was moved to the new format
- **es** Español: `«{title}» se pasó al nuevo formato`
- **fr** Français: `« {title} » est passé au nouveau format`
- **de** Deutsch: `„{title}“ wurde auf das neue Format umgestellt`
- **it** Italiano: `«{title}» è passato al nuovo formato`
- **pt** Português: `«{title}» passou para o novo formato`
- **nl** Nederlands: `“{title}” is overgezet naar het nieuwe formaat`
- **pl** Polski: `„{title}” przeniesiono do nowego formatu`
- **ru** Русский: `Книга «{title}» переведена в новый формат`
- **tr** Türkçe: `“{title}” yeni biçime taşındı`
- **ar** العربية: `نُقل «{title}» إلى التنسيق الجديد`
- **ja** 日本語: `『{title}』を新しい形式に移行しました`
- **zh-Hans** 简体中文: `《{title}》已转换为新格式`
- **hi** हिन्दी: `“{title}” को नए फ़ॉर्मैट में ले जाया गया`
- **mr** मराठी: `“{title}” नव्या फॉरमॅटमध्ये नेले गेले`

#### `local.movedUnopenedOpen`

- **en** (source): Open it
- **es** Español: `Abrirlo`
- **fr** Français: `L’ouvrir`
- **de** Deutsch: `Öffnen`
- **it** Italiano: `Aprilo`
- **pt** Português: `Abri-lo`
- **nl** Nederlands: `Openen`
- **pl** Polski: `Otwórz`
- **ru** Русский: `Открыть`
- **tr** Türkçe: `Aç`
- **ar** العربية: `فتحه`
- **ja** 日本語: `開く`
- **zh-Hans** 简体中文: `打开`
- **hi** हिन्दी: `इसे खोलें`
- **mr** मराठी: `ते उघडा`

#### `local.movedUnopenedNotNow`

- **en** (source): Not now
- **es** Español: `Ahora no`
- **fr** Français: `Pas maintenant`
- **de** Deutsch: `Nicht jetzt`
- **it** Italiano: `Non ora`
- **pt** Português: `Agora não`
- **nl** Nederlands: `Niet nu`
- **pl** Polski: `Nie teraz`
- **ru** Русский: `Не сейчас`
- **tr** Türkçe: `Şimdi değil`
- **ar** العربية: `ليس الآن`
- **ja** 日本語: `今はしない`
- **zh-Hans** 简体中文: `暂不`
- **hi** हिन्दी: `अभी नहीं`
- **mr** मराठी: `आत्ता नको`

## 15. Part of the book has not arrived in this tab (4 keys, 2026-11-28) — signed off (blanket, 2026-11-30)

> **Status: SIGNED OFF. Blanket sign-off by V, 2026-11-30, not a per-string read.** The drafts are Claude's; no native speaker reviewed them. The "UNSIGNED" and "not approved" wording below is the drafting note as it was written, and is superseded by this line.

Agora Part 0B, Task 7. A book is a spine plus one document per chapter; another tab's new chapter can reach this tab
spine first, its text a moment later. Until the text is here the chapter is read-only (no editor: a write into a text
that has not arrived would merge with the real one when it comes), and a copy of the book that leaves the tab (a
backup, a Word download's authorship stamp, the shelf's save) is refused or waits — never an empty chapter, never a
picture that is only its name. The keys sit in `client/index.html` in the `BEUK:next-strings` block, after
`next.themes.refused`, in all 13 packs there; Hindi and Marathi in the `BEUK:ui-hi-mr` block after `next.themes.refused`
too. **English is Claude's wording (the plan gives none). All 14 other languages are UNSIGNED drafts written by Claude by
hand** (no translation service or API was called): not approved, not read by a native speaker.

What each one is:

- `next.bodyNotArrived`: the quiet note on the desk in place of the editor (`studio/src/book/Desk.tsx`, `#bodyNotArrived`).
- `next.notArrived`: the toast when Export a backup is refused (`studio/src/book/BookProvider.tsx`); `{what}` lists what
  is missing, each chapter by its title (`side.untitled` when it has none), each picture by its name.
- `next.notArrivedStamp`: the toast when a Word download's authorship stamp is not sent for that reason (1.0's
  `authorshipStampDesk` sends no stamp when the book cannot be read); `{what}` as above.
- `next.notArrivedPicture`: what `{what}` says for a picture without a name.

Points worth a look:

- "Arrived in this tab": the text is on its way from another tab of this browser, not lost. Each draft keeps that
  sense (llegado, arrivé, angekommen, arrivato, chegou, aangekomen, dotarł, пришёл, ulaşmadı, يصل, 届いて, 到达, पहुँचा,
  पोहोचलेला); the tab is each pack's word in `next.bookReplaced` (ar: *علامة التبويب هذه*).
- `{what}` is a plain list (", "), no quotes: a title is the writer's own words.
- The stamp: *sellar / tamponner / stempeln / timbrare / carimbar / stempelen / oznaczyć / отметить / damgalamak / ختم /
  刻印 / 印记 / मुहर / शिक्का*. If a pack has a fixed word for the authorship stamp elsewhere, that one should win.
- Address forms as each pack's other `next.*` strings: *tú* (es), *tu* (it), *vous* (fr), *Sie* (de), the third person (pt),
  *u* (nl), the second person (pl, impersonal in `next.bodyNotArrived`), *вы* (ru), *siz* (tr), ar second person, ja polite, zh
  *你*, आप (hi), तुम्ही (mr).

#### `next.bodyNotArrived`

- **en** (source): This chapter’s text has not arrived in this tab yet. It opens for writing as soon as it does.
- **es** Español: `El texto de este capítulo aún no ha llegado a esta pestaña. Podrás escribir en él en cuanto llegue.`
- **fr** Français: `Le texte de ce chapitre n’est pas encore arrivé dans cet onglet. Vous pourrez y écrire dès qu’il sera là.`
- **de** Deutsch: `Der Text dieses Kapitels ist in diesem Tab noch nicht angekommen. Sobald er da ist, können Sie darin schreiben.`
- **it** Italiano: `Il testo di questo capitolo non è ancora arrivato in questa scheda. Potrai scriverci appena arriva.`
- **pt** Português: `O texto deste capítulo ainda não chegou a este separador. Poderá escrever nele assim que chegar.`
- **nl** Nederlands: `De tekst van dit hoofdstuk is nog niet in dit tabblad aangekomen. U kunt erin schrijven zodra hij er is.`
- **pl** Polski: `Tekst tego rozdziału jeszcze nie dotarł do tej karty. Pisanie w nim będzie możliwe, gdy tylko dotrze.`
- **ru** Русский: `Текст этой главы ещё не пришёл в эту вкладку. Писать в нём можно будет, как только он придёт.`
- **tr** Türkçe: `Bu bölümün metni henüz bu sekmeye ulaşmadı. Ulaşır ulaşmaz içine yazabilirsiniz.`
- **ar** العربية: `لم يصل نص هذا الفصل إلى علامة التبويب هذه بعد. يمكنك الكتابة فيه حالما يصل.`
- **ja** 日本語: `この章の本文はまだこのタブに届いていません。届きしだい書けるようになります。`
- **zh-Hans** 简体中文: `本章的正文还没有到达这个标签页。一到达就可以在其中写作。`
- **hi** हिन्दी: `इस अध्याय का पाठ अभी इस टैब में नहीं पहुँचा है। जैसे ही पहुँचेगा, आप इसमें लिख सकेंगे।`
- **mr** मराठी: `या प्रकरणाचा मजकूर अजून या टॅबमध्ये पोहोचलेला नाही. तो पोहोचताच तुम्ही त्यात लिहू शकाल.`

#### `next.notArrived`

- **en** (source): Part of this book has not arrived in this tab yet: {what}. Nothing was exported — try again in a moment.
- **es** Español: `Parte de este libro aún no ha llegado a esta pestaña: {what}. No se exportó nada — inténtalo de nuevo en un momento.`
- **fr** Français: `Une partie de ce livre n’est pas encore arrivée dans cet onglet : {what}. Rien n’a été exporté — réessayez dans un instant.`
- **de** Deutsch: `Ein Teil dieses Buches ist in diesem Tab noch nicht angekommen: {what}. Es wurde nichts exportiert — versuchen Sie es gleich noch einmal.`
- **it** Italiano: `Una parte di questo libro non è ancora arrivata in questa scheda: {what}. Non è stato esportato nulla — riprova tra un momento.`
- **pt** Português: `Parte deste livro ainda não chegou a este separador: {what}. Nada foi exportado — tente de novo daqui a pouco.`
- **nl** Nederlands: `Een deel van dit boek is nog niet in dit tabblad aangekomen: {what}. Er is niets geëxporteerd — probeer het zo opnieuw.`
- **pl** Polski: `Część tej książki jeszcze nie dotarła do tej karty: {what}. Nic nie zostało wyeksportowane — spróbuj ponownie za chwilę.`
- **ru** Русский: `Часть этой книги ещё не пришла в эту вкладку: {what}. Ничего не экспортировано — попробуйте ещё раз через минуту.`
- **tr** Türkçe: `Bu kitabın bir kısmı henüz bu sekmeye ulaşmadı: {what}. Hiçbir şey dışa aktarılmadı — birazdan yeniden deneyin.`
- **ar** العربية: `لم يصل جزء من هذا الكتاب إلى علامة التبويب هذه بعد: {what}. لم يُصدَّر شيء — حاول مرة أخرى بعد لحظة.`
- **ja** 日本語: `この本の一部がまだこのタブに届いていません：{what}。何も書き出されていません。少ししてからもう一度お試しください。`
- **zh-Hans** 简体中文: `本书的一部分还没有到达这个标签页：{what}。没有导出任何内容——请稍后再试。`
- **hi** हिन्दी: `इस किताब का एक हिस्सा अभी इस टैब में नहीं पहुँचा है: {what}। कुछ भी एक्सपोर्ट नहीं किया गया — थोड़ी देर में फिर से कोशिश करें।`
- **mr** मराठी: `या पुस्तकाचा काही भाग अजून या टॅबमध्ये पोहोचलेला नाही: {what}. काहीही एक्सपोर्ट केले नाही — थोड्या वेळाने पुन्हा प्रयत्न करा.`

#### `next.notArrivedStamp`

- **en** (source): Part of this book has not arrived in this tab yet: {what}. This download was not stamped as yours.
- **es** Español: `Parte de este libro aún no ha llegado a esta pestaña: {what}. Esta descarga no se selló como tuya.`
- **fr** Français: `Une partie de ce livre n’est pas encore arrivée dans cet onglet : {what}. Ce téléchargement n’a pas été tamponné à votre nom.`
- **de** Deutsch: `Ein Teil dieses Buches ist in diesem Tab noch nicht angekommen: {what}. Dieser Download wurde nicht als Ihrer gestempelt.`
- **it** Italiano: `Una parte di questo libro non è ancora arrivata in questa scheda: {what}. Questo download non è stato timbrato come tuo.`
- **pt** Português: `Parte deste livro ainda não chegou a este separador: {what}. Esta transferência não foi carimbada como sua.`
- **nl** Nederlands: `Een deel van dit boek is nog niet in dit tabblad aangekomen: {what}. Deze download is niet als de uwe gestempeld.`
- **pl** Polski: `Część tej książki jeszcze nie dotarła do tej karty: {what}. To pobranie nie zostało oznaczone jako twoje.`
- **ru** Русский: `Часть этой книги ещё не пришла в эту вкладку: {what}. Эта загрузка не отмечена как ваша.`
- **tr** Türkçe: `Bu kitabın bir kısmı henüz bu sekmeye ulaşmadı: {what}. Bu indirme sizin adınıza damgalanmadı.`
- **ar** العربية: `لم يصل جزء من هذا الكتاب إلى علامة التبويب هذه بعد: {what}. لم يُختم هذا التنزيل باسمك.`
- **ja** 日本語: `この本の一部がまだこのタブに届いていません：{what}。このダウンロードには、あなたのものである刻印が付いていません。`
- **zh-Hans** 简体中文: `本书的一部分还没有到达这个标签页：{what}。这次下载没有盖上你的作者印记。`
- **hi** हिन्दी: `इस किताब का एक हिस्सा अभी इस टैब में नहीं पहुँचा है: {what}। इस डाउनलोड पर आपके नाम की मुहर नहीं लगी।`
- **mr** मराठी: `या पुस्तकाचा काही भाग अजून या टॅबमध्ये पोहोचलेला नाही: {what}. या डाउनलोडवर तुमच्या नावाचा शिक्का लागला नाही.`

#### `next.notArrivedPicture`

- **en** (source): a picture
- **es** Español: `una imagen`
- **fr** Français: `une image`
- **de** Deutsch: `ein Bild`
- **it** Italiano: `un’immagine`
- **pt** Português: `uma imagem`
- **nl** Nederlands: `een afbeelding`
- **pl** Polski: `obraz`
- **ru** Русский: `изображение`
- **tr** Türkçe: `bir görsel`
- **ar** العربية: `صورة`
- **ja** 日本語: `画像`
- **zh-Hans** 简体中文: `一张图片`
- **hi** हिन्दी: `एक चित्र`
- **mr** मराठी: `एक चित्र`

### Fix round 1: 7 more keys (2026-11-28)

Ruling R35. While a chapter's text has not arrived in this tab: a display shows the book with that chapter marked
(`next.arrivingShort`, the contents page's entry) or says so once (`next.arriving`); a count made without it says it is
partial (`next.partial`: insights, goals, History's word count); a writer action that changes several chapters (structure
and chapter operations, Use on every chapter, autoformat) and History's actions are refused with `next.notArrivedWait`;
the shelf save that waits says why after a moment (`next.shelfWaits`). An error boundary around the studio's main
panels says `next.panelFailed` with one button, `next.panelRetry`. Same places as the keys above (after
`next.notArrivedPicture`, in all 15 packs). **English is Claude's wording. All 14 other languages are UNSIGNED drafts
written by Claude by hand** (generated into the packs and this list from one table, so they match byte for byte).

Points worth a look:

- "Arriving" / "on its way": each pack's word of motion toward the tab (llegando, en route, unterwegs, in arrivo, a
  chegar, onderweg, w drodze, в пути, ulaşıyor, في الطريق, 届いている途中, 传来, पहुँच रहा, पोहोचत); `next.arrivingShort`
  follows a title in a list, so it is lower case where the pack allows.
- `next.panelFailed` never says "error": the book is safe, only a panel did not draw.
- `next.panelRetry` takes the form of each pack's other buttons.

#### `next.arriving`

- **en** (source): Still arriving in this tab: {what}.
- **es** Español: `Aún llegando a esta pestaña: {what}.`
- **fr** Français: `Encore en route vers cet onglet : {what}.`
- **de** Deutsch: `Noch unterwegs zu diesem Tab: {what}.`
- **it** Italiano: `Ancora in arrivo in questa scheda: {what}.`
- **pt** Português: `Ainda a chegar a este separador: {what}.`
- **nl** Nederlands: `Nog onderweg naar dit tabblad: {what}.`
- **pl** Polski: `Wciąż w drodze do tej karty: {what}.`
- **ru** Русский: `Ещё в пути в эту вкладку: {what}.`
- **tr** Türkçe: `Bu sekmeye hâlâ ulaşıyor: {what}.`
- **ar** العربية: `لا يزال في الطريق إلى علامة التبويب هذه: {what}.`
- **ja** 日本語: `このタブにまだ届いている途中です：{what}。`
- **zh-Hans** 简体中文: `仍在传到这个标签页：{what}。`
- **hi** हिन्दी: `अभी इस टैब में पहुँच रहा है: {what}।`
- **mr** मराठी: `अजून या टॅबमध्ये पोहोचत आहे: {what}.`

#### `next.arrivingShort`

- **en** (source): arriving…
- **es** Español: `llegando…`
- **fr** Français: `en route…`
- **de** Deutsch: `unterwegs…`
- **it** Italiano: `in arrivo…`
- **pt** Português: `a chegar…`
- **nl** Nederlands: `onderweg…`
- **pl** Polski: `w drodze…`
- **ru** Русский: `в пути…`
- **tr** Türkçe: `ulaşıyor…`
- **ar** العربية: `في الطريق…`
- **ja** 日本語: `届いている途中…`
- **zh-Hans** 简体中文: `正在传来…`
- **hi** हिन्दी: `पहुँच रहा है…`
- **mr** मराठी: `पोहोचत आहे…`

#### `next.partial`

- **en** (source): Counted without what is still arriving in this tab: {what}.
- **es** Español: `Contado sin lo que aún está llegando a esta pestaña: {what}.`
- **fr** Français: `Compté sans ce qui est encore en route vers cet onglet : {what}.`
- **de** Deutsch: `Gezählt ohne das, was noch zu diesem Tab unterwegs ist: {what}.`
- **it** Italiano: `Contato senza ciò che è ancora in arrivo in questa scheda: {what}.`
- **pt** Português: `Contado sem o que ainda está a chegar a este separador: {what}.`
- **nl** Nederlands: `Geteld zonder wat nog onderweg is naar dit tabblad: {what}.`
- **pl** Polski: `Policzono bez tego, co wciąż jest w drodze do tej karty: {what}.`
- **ru** Русский: `Подсчитано без того, что ещё в пути в эту вкладку: {what}.`
- **tr** Türkçe: `Bu sekmeye hâlâ ulaşmakta olanlar olmadan sayıldı: {what}.`
- **ar** العربية: `حُسب دون ما لا يزال في الطريق إلى علامة التبويب هذه: {what}.`
- **ja** 日本語: `このタブにまだ届いていないものを除いて数えています：{what}。`
- **zh-Hans** 简体中文: `统计时未包括仍在传到这个标签页的内容：{what}。`
- **hi** हिन्दी: `इस टैब में अभी पहुँच रहे हिस्से के बिना गिना गया: {what}।`
- **mr** मराठी: `या टॅबमध्ये अजून पोहोचत असलेल्या भागाशिवाय मोजले: {what}.`

#### `next.notArrivedWait`

- **en** (source): Part of this book has not arrived in this tab yet: {what}. Try again once it has.
- **es** Español: `Parte de este libro aún no ha llegado a esta pestaña: {what}. Inténtalo de nuevo cuando haya llegado.`
- **fr** Français: `Une partie de ce livre n’est pas encore arrivée dans cet onglet : {what}. Réessayez quand elle sera là.`
- **de** Deutsch: `Ein Teil dieses Buches ist in diesem Tab noch nicht angekommen: {what}. Versuchen Sie es erneut, sobald er da ist.`
- **it** Italiano: `Una parte di questo libro non è ancora arrivata in questa scheda: {what}. Riprova quando sarà arrivata.`
- **pt** Português: `Parte deste livro ainda não chegou a este separador: {what}. Tente de novo quando tiver chegado.`
- **nl** Nederlands: `Een deel van dit boek is nog niet in dit tabblad aangekomen: {what}. Probeer het opnieuw zodra het er is.`
- **pl** Polski: `Część tej książki jeszcze nie dotarła do tej karty: {what}. Spróbuj ponownie, gdy dotrze.`
- **ru** Русский: `Часть этой книги ещё не пришла в эту вкладку: {what}. Попробуйте ещё раз, когда она придёт.`
- **tr** Türkçe: `Bu kitabın bir kısmı henüz bu sekmeye ulaşmadı: {what}. Ulaştığında yeniden deneyin.`
- **ar** العربية: `لم يصل جزء من هذا الكتاب إلى علامة التبويب هذه بعد: {what}. حاول مرة أخرى حين يصل.`
- **ja** 日本語: `この本の一部がまだこのタブに届いていません：{what}。届いてからもう一度お試しください。`
- **zh-Hans** 简体中文: `本书的一部分还没有到达这个标签页：{what}。等它到达后再试。`
- **hi** हिन्दी: `इस किताब का एक हिस्सा अभी इस टैब में नहीं पहुँचा है: {what}। उसके पहुँचने पर फिर से कोशिश करें।`
- **mr** मराठी: `या पुस्तकाचा काही भाग अजून या टॅबमध्ये पोहोचलेला नाही: {what}. तो पोहोचल्यावर पुन्हा प्रयत्न करा.`

#### `next.shelfWaits`

- **en** (source): The shelf save waits for part of this book to arrive in this tab: {what}.
- **es** Español: `El guardado en tu estantería espera a que llegue a esta pestaña parte de este libro: {what}.`
- **fr** Français: `L’enregistrement sur votre étagère attend qu’une partie de ce livre arrive dans cet onglet : {what}.`
- **de** Deutsch: `Das Speichern im Regal wartet, bis ein Teil dieses Buches in diesem Tab angekommen ist: {what}.`
- **it** Italiano: `Il salvataggio sullo scaffale aspetta che una parte di questo libro arrivi in questa scheda: {what}.`
- **pt** Português: `A gravação na sua estante espera que parte deste livro chegue a este separador: {what}.`
- **nl** Nederlands: `Het opslaan op uw boekenplank wacht tot een deel van dit boek in dit tabblad is aangekomen: {what}.`
- **pl** Polski: `Zapis na półce czeka, aż część tej książki dotrze do tej karty: {what}.`
- **ru** Русский: `Сохранение на полку ждёт, пока часть этой книги придёт в эту вкладку: {what}.`
- **tr** Türkçe: `Raf kaydı, bu kitabın bir kısmının bu sekmeye ulaşmasını bekliyor: {what}.`
- **ar** العربية: `ينتظر الحفظ على رفّك وصول جزء من هذا الكتاب إلى علامة التبويب هذه: {what}.`
- **ja** 日本語: `本棚への保存は、この本の一部がこのタブに届くのを待っています：{what}。`
- **zh-Hans** 简体中文: `书架保存正在等待本书的一部分到达这个标签页：{what}。`
- **hi** हिन्दी: `शेल्फ़ पर सेव, इस किताब के एक हिस्से के इस टैब में पहुँचने का इंतज़ार कर रहा है: {what}।`
- **mr** मराठी: `शेल्फवरील सेव्ह, या पुस्तकाचा काही भाग या टॅबमध्ये पोहोचण्याची वाट पाहत आहे: {what}.`

#### `next.panelFailed`

- **en** (source): This part of the studio could not be shown just now. Your book is safe on this device.
- **es** Español: `Esta parte del estudio no se pudo mostrar ahora. Tu libro está a salvo en este dispositivo.`
- **fr** Français: `Cette partie du studio n’a pas pu s’afficher pour le moment. Votre livre est en sécurité sur cet appareil.`
- **de** Deutsch: `Dieser Teil des Studios konnte gerade nicht angezeigt werden. Ihr Buch ist auf diesem Gerät sicher.`
- **it** Italiano: `Questa parte dello studio non si è potuta mostrare ora. Il tuo libro è al sicuro su questo dispositivo.`
- **pt** Português: `Esta parte do estúdio não pôde ser mostrada agora. O seu livro está seguro neste dispositivo.`
- **nl** Nederlands: `Dit deel van de studio kon nu niet worden getoond. Uw boek is veilig op dit apparaat.`
- **pl** Polski: `Tej części studia nie udało się teraz pokazać. Twoja książka jest bezpieczna na tym urządzeniu.`
- **ru** Русский: `Эту часть студии сейчас не удалось показать. Ваша книга в безопасности на этом устройстве.`
- **tr** Türkçe: `Stüdyonun bu bölümü şu anda gösterilemedi. Kitabınız bu cihazda güvende.`
- **ar** العربية: `تعذّر عرض هذا الجزء من الاستوديو الآن. كتابك في أمان على هذا الجهاز.`
- **ja** 日本語: `スタジオのこの部分を今は表示できませんでした。本はこのデバイスに安全に保存されています。`
- **zh-Hans** 简体中文: `工作室的这一部分暂时无法显示。你的书在这台设备上是安全的。`
- **hi** हिन्दी: `स्टूडियो का यह हिस्सा अभी दिखाया नहीं जा सका। आपकी किताब इस डिवाइस पर सुरक्षित है।`
- **mr** मराठी: `स्टुडिओचा हा भाग आत्ता दाखवता आला नाही. तुमचे पुस्तक या डिव्हाइसवर सुरक्षित आहे.`

#### `next.panelRetry`

- **en** (source): Show it again
- **es** Español: `Mostrarla de nuevo`
- **fr** Français: `L’afficher à nouveau`
- **de** Deutsch: `Erneut anzeigen`
- **it** Italiano: `Mostrala di nuovo`
- **pt** Português: `Mostrar de novo`
- **nl** Nederlands: `Opnieuw tonen`
- **pl** Polski: `Pokaż ponownie`
- **ru** Русский: `Показать снова`
- **tr** Türkçe: `Yeniden göster`
- **ar** العربية: `اعرضه مرة أخرى`
- **ja** 日本語: `もう一度表示`
- **zh-Hans** 简体中文: `再次显示`
- **hi** हिन्दी: `फिर से दिखाएँ`
- **mr** मराठी: `पुन्हा दाखवा`

### Fix round 3: 2 more keys (2026-11-28)

Rulings R40 and R41. `next.compareWaits`: the quiet toast when 1.0's comparison of the desk with its shelf copy (a
save's 409, the reconnect flush, the sign-in reconcile) has waited 5 s for a chapter still arriving in this tab; it
runs when the chapter arrives. `next.goalsWait`: a Goals change (a goal, the deadline, the writing days, Clear
tracking) asked for while a chapter is arriving; it is saved the moment the chapter arrives. Same places as the keys
above (after `next.panelRetry`). **English is Claude's wording; 14 UNSIGNED drafts, generated with this list from one
table.** "Shelf copy" follows `next.shelfWaits`.

#### `next.compareWaits`

- **en** (source): Comparing this book with your shelf copy waits for part of it to arrive in this tab: {what}.
- **es** Español: `La comparación de este libro con tu copia de la estantería espera a que llegue a esta pestaña parte de él: {what}.`
- **fr** Français: `La comparaison de ce livre avec votre copie de l’étagère attend qu’une partie arrive dans cet onglet : {what}.`
- **de** Deutsch: `Der Vergleich dieses Buches mit Ihrer Regal-Kopie wartet, bis ein Teil davon in diesem Tab angekommen ist: {what}.`
- **it** Italiano: `Il confronto di questo libro con la tua copia sullo scaffale aspetta che ne arrivi una parte in questa scheda: {what}.`
- **pt** Português: `A comparação deste livro com a sua cópia na estante espera que parte dele chegue a este separador: {what}.`
- **nl** Nederlands: `Het vergelijken van dit boek met uw kopie op de boekenplank wacht tot een deel ervan in dit tabblad is aangekomen: {what}.`
- **pl** Polski: `Porównanie tej książki z jej kopią na półce czeka, aż część z niej dotrze do tej karty: {what}.`
- **ru** Русский: `Сравнение этой книги с копией на полке ждёт, пока её часть придёт в эту вкладку: {what}.`
- **tr** Türkçe: `Bu kitabın raftaki kopyanızla karşılaştırılması, bir kısmının bu sekmeye ulaşmasını bekliyor: {what}.`
- **ar** العربية: `تنتظر مقارنة هذا الكتاب بنسختك على الرف وصول جزء منه إلى علامة التبويب هذه: {what}.`
- **ja** 日本語: `この本と本棚のコピーとの比較は、本の一部がこのタブに届くのを待っています：{what}。`
- **zh-Hans** 简体中文: `将本书与书架副本比较，正在等待本书的一部分到达这个标签页：{what}。`
- **hi** हिन्दी: `इस किताब की शेल्फ़ वाली कॉपी से तुलना, इसके एक हिस्से के इस टैब में पहुँचने का इंतज़ार कर रही है: {what}।`
- **mr** मराठी: `या पुस्तकाची शेल्फवरील प्रतीशी तुलना, त्याचा काही भाग या टॅबमध्ये पोहोचण्याची वाट पाहत आहे: {what}.`

#### `next.goalsWait`

- **en** (source): Your goals are saved once all of this book has arrived in this tab: {what}.
- **es** Español: `Tus metas se guardan en cuanto todo este libro haya llegado a esta pestaña: {what}.`
- **fr** Français: `Vos objectifs seront enregistrés dès que tout ce livre sera arrivé dans cet onglet : {what}.`
- **de** Deutsch: `Ihre Ziele werden gespeichert, sobald dieses ganze Buch in diesem Tab angekommen ist: {what}.`
- **it** Italiano: `I tuoi obiettivi si salvano appena tutto questo libro sarà arrivato in questa scheda: {what}.`
- **pt** Português: `Os seus objetivos são guardados assim que todo este livro tiver chegado a este separador: {what}.`
- **nl** Nederlands: `Uw doelen worden opgeslagen zodra dit hele boek in dit tabblad is aangekomen: {what}.`
- **pl** Polski: `Twoje cele zostaną zapisane, gdy cała ta książka dotrze do tej karty: {what}.`
- **ru** Русский: `Ваши цели сохранятся, как только вся книга придёт в эту вкладку: {what}.`
- **tr** Türkçe: `Hedefleriniz, bu kitabın tamamı bu sekmeye ulaştığında kaydedilir: {what}.`
- **ar** العربية: `تُحفظ أهدافك حالما يصل هذا الكتاب كله إلى علامة التبويب هذه: {what}.`
- **ja** 日本語: `この本のすべてがこのタブに届きしだい、目標が保存されます：{what}。`
- **zh-Hans** 简体中文: `本书全部到达这个标签页后，你的目标就会保存：{what}。`
- **hi** हिन्दी: `जैसे ही यह पूरी किताब इस टैब में पहुँचेगी, आपके लक्ष्य सेव हो जाएँगे: {what}।`
- **mr** मराठी: `हे संपूर्ण पुस्तक या टॅबमध्ये पोहोचताच तुमची उद्दिष्टे सेव्ह होतील: {what}.`

### Fix round 5: 1 more key (2026-11-28)

Ruling R44. `next.goalsNotSaved`: a Goals change that waited for a chapter (`next.goalsWait`) and was never written,
because its book closed or a newer generation replaced it before all of its chapters arrived in this tab. Same place as
the keys above (after `next.goalsWait`). **English is Claude's wording; 14 UNSIGNED drafts, generated with this list from
one table.** The quotes around the title follow each language's `shelf.removeAria` (Japanese 「」, Chinese 《》).

#### `next.goalsNotSaved`

- **en** (source): The change to your goals for “{title}” was not saved: the book closed before all of it had arrived in this tab.
- **es** Español: `El cambio en tus metas de «{title}» no se guardó: el libro se cerró antes de que llegara entero a esta pestaña.`
- **fr** Français: `La modification de vos objectifs pour « {title} » n’a pas été enregistrée : le livre a été fermé avant d’être arrivé en entier dans cet onglet.`
- **de** Deutsch: `Die Änderung Ihrer Ziele für „{title}“ wurde nicht gespeichert: Das Buch wurde geschlossen, bevor es ganz in diesem Tab angekommen war.`
- **it** Italiano: `La modifica ai tuoi obiettivi per «{title}» non è stata salvata: il libro è stato chiuso prima di arrivare per intero in questa scheda.`
- **pt** Português: `A alteração aos seus objetivos de «{title}» não foi guardada: o livro foi fechado antes de chegar todo a este separador.`
- **nl** Nederlands: `De wijziging van uw doelen voor ‘{title}’ is niet opgeslagen: het boek werd gesloten voordat het helemaal in dit tabblad was aangekomen.`
- **pl** Polski: `Zmiana celów dla „{title}” nie została zapisana: książkę zamknięto, zanim cała dotarła do tej karty.`
- **ru** Русский: `Изменение целей для «{title}» не сохранено: книгу закрыли раньше, чем она целиком пришла в эту вкладку.`
- **tr** Türkçe: `“{title}” için hedeflerinizdeki değişiklik kaydedilmedi: kitap, tamamı bu sekmeye ulaşmadan kapandı.`
- **ar** العربية: `لم يُحفظ تغيير أهدافك لكتاب «{title}»: أُغلق الكتاب قبل أن يصل كله إلى علامة التبويب هذه.`
- **ja** 日本語: `「{title}」の目標の変更は保存されませんでした：本のすべてがこのタブに届く前に、本が閉じられました。`
- **zh-Hans** 简体中文: `《{title}》的目标更改未保存：本书在全部到达这个标签页之前就已关闭。`
- **hi** हिन्दी: `“{title}” के लक्ष्यों में किया बदलाव सेव नहीं हुआ: किताब इस टैब में पूरी पहुँचने से पहले ही बंद हो गई।`
- **mr** मराठी: `“{title}” च्या उद्दिष्टांतील बदल सेव्ह झाला नाही: पुस्तक या टॅबमध्ये पूर्ण पोहोचण्याआधीच बंद झाले.`

### Final fix wave: 1 more key (2026-11-30)

Ruling R62. `next.neverStored`: the toast when a book opens with a chapter whose text never reached this device's
storage (a new chapter's spine write committed before its body's database did, and the tab died between): its body's
database holds nothing and no other tab answers, so the studio marks it arrived as an empty chapter
(`studio/src/book/store.ts` `OpenBook.settleNeverStored`, `studio/src/book/BookProvider.tsx`). `{what}` lists those
chapters by title, as `next.notArrived` does. Same place as the keys above (after `next.goalsNotSaved`, in all 15
packs). **English is Claude's wording; 14 UNSIGNED drafts written by Claude by hand** (no translation service or API
was called), generated into the packs and this list from one table, so they match byte for byte.

Points worth a look:

- "Merged in, never replaced": text another tab still holds joins the chapter (Yjs); it is not lost and does not
  replace what the writer types meanwhile. The drafts keep that sense (fusiona, fusionné, zusammengeführt, unito,
  integrado, samengevoegd, scalony, объединён, birleştirilir, يُدمج, 統合, 合并, जोड़ दिया, जोडला).
- "Opened here as empty" is number-neutral on purpose: `{what}` may name several chapters.
- The tab is each pack's word in `next.bookReplaced`.

#### `next.neverStored`

- **en** (source): This device never stored the text of: {what}. Opened here as empty; if another tab still holds that text, it is merged in, never replaced.
- **es** Español: `Este dispositivo nunca guardó el texto de: {what}. Se abre aquí vacío; si otra pestaña aún tiene ese texto, se fusiona, nunca se reemplaza.`
- **fr** Français: `Cet appareil n’a jamais enregistré le texte de : {what}. Ouvert ici vide ; si un autre onglet détient encore ce texte, il est fusionné, jamais remplacé.`
- **de** Deutsch: `Dieses Gerät hat diesen Text nie gespeichert: {what}. Hier leer geöffnet; hat ein anderer Tab diesen Text noch, wird er zusammengeführt, nie ersetzt.`
- **it** Italiano: `Questo dispositivo non ha mai salvato il testo di: {what}. Aperto qui vuoto; se un’altra scheda ha ancora quel testo, viene unito, mai sostituito.`
- **pt** Português: `Este dispositivo nunca guardou o texto de: {what}. Aberto aqui vazio; se outro separador ainda tiver esse texto, ele é integrado, nunca substituído.`
- **nl** Nederlands: `Dit apparaat heeft deze tekst nooit opgeslagen: {what}. Hier leeg geopend; heeft een ander tabblad die tekst nog, dan wordt hij samengevoegd, nooit vervangen.`
- **pl** Polski: `To urządzenie nigdy nie zapisało tekstu: {what}. Otwarto tu jako pusty; jeśli inna karta wciąż ma ten tekst, zostanie on scalony, nigdy zastąpiony.`
- **ru** Русский: `Это устройство так и не сохранило текст: {what}. Здесь открыто пустым; если этот текст ещё есть в другой вкладке, он будет объединён, а не заменён.`
- **tr** Türkçe: `Bu cihaz şu metni hiç kaydetmedi: {what}. Burada boş açıldı; başka bir sekme bu metni hâlâ tutuyorsa metin birleştirilir, asla üzerine yazılmaz.`
- **ar** العربية: `لم يحفظ هذا الجهاز نص: {what}. فُتح هنا فارغًا؛ وإن كانت علامة تبويب أخرى لا تزال تحتفظ بهذا النص، فإنه يُدمج ولا يُستبدل أبدًا.`
- **ja** 日本語: `このデバイスには次の本文が一度も保存されていません：{what}。ここでは空の状態で開いています。別のタブにまだその本文があれば、置き換えられることなく統合されます。`
- **zh-Hans** 简体中文: `这台设备从未保存过以下正文：{what}。这里以空白打开；如果另一个标签页仍保有这些正文，它们会被合并进来，绝不会被替换。`
- **hi** हिन्दी: `इस डिवाइस ने इनका पाठ कभी सेव नहीं किया: {what}। यहाँ यह खाली खुला है; अगर किसी दूसरे टैब में वह पाठ अब भी है, तो वह जोड़ दिया जाता है, कभी बदला नहीं जाता।`
- **mr** मराठी: `या डिव्हाइसने यांचा मजकूर कधीच सेव्ह केला नाही: {what}. इथे तो रिकामा उघडला आहे; दुसऱ्या टॅबमध्ये तो मजकूर अजून असेल, तर तो जोडला जातो, कधीही बदलला जात नाही.`

## 16. The import's overlay: one import at a time, its progress and its Cancel (13 keys, 2026-11-30) — signed off (blanket, 2026-11-30)

> **Status: SIGNED OFF. Blanket sign-off by V, 2026-11-30, not a per-string read.** The drafts are Claude's; no native speaker reviewed them. The "UNSIGNED" and "not approved" wording below is the drafting note as it was written, and is superseded by this line.

The overlay that greys the page while the Import button's import runs (`client/index.html` BEUK:importbusy; the 2.0
studio shows 1.0's own markup, `studio/src/import/ImportHost.tsx`). Its 13 keys sit in `client/index.html` `UI_STRINGS`:
the `BEUK:importbusy strings` block (`IMPORTBUSY_STRINGS`, English and the 12 packs beside it, right after the
`BEUK:bookviewer` block) and, for Hindi and Marathi, the `BEUK:ui-hi-mr` block, after `bv.part`. **UNSIGNED. English is
Claude's, for V to confirm in the PR. All 14 other languages below are drafts written by Claude by hand: not approved, not
read by a native speaker.** No translation service or API was called. Numbered 16 after Agora 0B's sections 14 and 15 merged first.

- `impbusy.pages` carries `{done}` and `{total}` (pages read of the whole, a PDF's), not `{n}`: 1.0's rule picks a
  `Plural` twin for an `{n}` call, and this line has no plural to choose. Hindi and Marathi put the total first, as their
  page counts (`bv.p`) do.
- `impbusy.cancel` repeats each language's "Cancel" (`set.cancel`): Turkish keeps `Vazgeç`.
- `impbusy.wait` is shown only when a file was cancelled and its reading has not let go yet, and the next file waits for it.

### `impbusy.title`

- **en** (source, Claude's): Importing your manuscript
- **es** Español: `Importando tu manuscrito`
- **fr** Français: `Importation de votre manuscrit`
- **de** Deutsch: `Ihr Manuskript wird importiert`
- **it** Italiano: `Importazione del tuo manoscritto`
- **pt** Português: `A importar o seu manuscrito`
- **nl** Nederlands: `Uw manuscript wordt geïmporteerd`
- **pl** Polski: `Importowanie rękopisu`
- **ru** Русский: `Импорт рукописи`
- **tr** Türkçe: `El yazmanız içe aktarılıyor`
- **ar** العربية: `جارٍ استيراد مخطوطتك`
- **hi** हिन्दी: `आपकी पांडुलिपि इम्पोर्ट हो रही है`
- **mr** मराठी: `तुमचे हस्तलिखित इम्पोर्ट होत आहे`
- **ja** 日本語: `原稿を読み込んでいます`
- **zh-Hans** 简体中文: `正在导入你的书稿`

### `impbusy.bar`

- **en** (source, Claude's): Import progress
- **es** Español: `Progreso de la importación`
- **fr** Français: `Progression de l’importation`
- **de** Deutsch: `Fortschritt des Imports`
- **it** Italiano: `Avanzamento dell’importazione`
- **pt** Português: `Progresso da importação`
- **nl** Nederlands: `Voortgang van het importeren`
- **pl** Polski: `Postęp importu`
- **ru** Русский: `Ход импорта`
- **tr** Türkçe: `İçe aktarma ilerlemesi`
- **ar** العربية: `تقدّم الاستيراد`
- **hi** हिन्दी: `इम्पोर्ट की प्रगति`
- **mr** मराठी: `इम्पोर्टची प्रगती`
- **ja** 日本語: `読み込みの進行状況`
- **zh-Hans** 简体中文: `导入进度`

### `impbusy.cancel`

- **en** (source, Claude's): Cancel
- **es** Español: `Cancelar`
- **fr** Français: `Annuler`
- **de** Deutsch: `Abbrechen`
- **it** Italiano: `Annulla`
- **pt** Português: `Cancelar`
- **nl** Nederlands: `Annuleren`
- **pl** Polski: `Anuluj`
- **ru** Русский: `Отмена`
- **tr** Türkçe: `Vazgeç`
- **ar** العربية: `إلغاء`
- **hi** हिन्दी: `रद्द करें`
- **mr** मराठी: `रद्द करा`
- **ja** 日本語: `キャンセル`
- **zh-Hans** 简体中文: `取消`

### `impbusy.noCancel`

- **en** (source, Claude's): This step writes your book, so it cannot be stopped part-way.
- **es** Español: `Este paso escribe tu libro, así que no se puede detener a medias.`
- **fr** Français: `Cette étape écrit votre livre : elle ne peut pas être interrompue en cours de route.`
- **de** Deutsch: `Dieser Schritt schreibt Ihr Buch und kann daher nicht mittendrin angehalten werden.`
- **it** Italiano: `Questo passaggio scrive il tuo libro, quindi non si può fermare a metà.`
- **pt** Português: `Este passo escreve o seu livro, por isso não pode ser interrompido a meio.`
- **nl** Nederlands: `Deze stap schrijft uw boek en kan daarom niet halverwege worden gestopt.`
- **pl** Polski: `Ten krok zapisuje książkę, więc nie można go przerwać w połowie.`
- **ru** Русский: `На этом шаге записывается ваша книга, поэтому его нельзя прервать на полпути.`
- **tr** Türkçe: `Bu adım kitabınızı yazıyor; bu yüzden yarıda durdurulamaz.`
- **ar** العربية: `هذه الخطوة تكتب كتابك، لذا لا يمكن إيقافها في منتصفها.`
- **hi** हिन्दी: `यह चरण आपकी किताब लिख रहा है, इसलिए इसे बीच में रोका नहीं जा सकता।`
- **mr** मराठी: `या टप्प्यात तुमचे पुस्तक लिहिले जात आहे, त्यामुळे ते मध्येच थांबवता येत नाही.`
- **ja** 日本語: `この手順では本を書き込んでいるため、途中で止めることはできません。`
- **zh-Hans** 简体中文: `这一步正在写入你的书，因此不能中途停止。`

### `impbusy.cancelled`

- **en** (source, Claude's): Import cancelled. Your book is just as it was.
- **es** Español: `Importación cancelada. Tu libro está tal como estaba.`
- **fr** Français: `Importation annulée. Votre livre est tel qu’il était.`
- **de** Deutsch: `Import abgebrochen. Ihr Buch ist so, wie es war.`
- **it** Italiano: `Importazione annullata. Il tuo libro è com’era.`
- **pt** Português: `Importação cancelada. O seu livro está tal como estava.`
- **nl** Nederlands: `Importeren geannuleerd. Uw boek is zoals het was.`
- **pl** Polski: `Import anulowany. Książka jest taka jak przedtem.`
- **ru** Русский: `Импорт отменён. Книга осталась такой, какой была.`
- **tr** Türkçe: `İçe aktarma iptal edildi. Kitabınız olduğu gibi duruyor.`
- **ar** العربية: `أُلغي الاستيراد. كتابك كما كان تمامًا.`
- **hi** हिन्दी: `इम्पोर्ट रद्द हुआ। आपकी किताब वैसी ही है जैसी थी।`
- **mr** मराठी: `इम्पोर्ट रद्द केले. तुमचे पुस्तक जसे होते तसेच आहे.`
- **ja** 日本語: `読み込みをキャンセルしました。本は元のままです。`
- **zh-Hans** 简体中文: `已取消导入。你的书保持原样。`

### `impbusy.wait`

- **en** (source, Claude's): Finishing with the file you cancelled…
- **es** Español: `Terminando con el archivo que cancelaste…`
- **fr** Français: `Libération du fichier que vous avez annulé…`
- **de** Deutsch: `Die abgebrochene Datei wird noch freigegeben…`
- **it** Italiano: `Rilascio del file che hai annullato…`
- **pt** Português: `A libertar o ficheiro que cancelou…`
- **nl** Nederlands: `Het geannuleerde bestand wordt nog vrijgegeven…`
- **pl** Polski: `Zwalnianie anulowanego pliku…`
- **ru** Русский: `Освобождаем отменённый файл…`
- **tr** Türkçe: `İptal ettiğiniz dosya bırakılıyor…`
- **ar** العربية: `جارٍ إفلات الملف الذي ألغيته…`
- **hi** हिन्दी: `रद्द की गई फ़ाइल को छोड़ा जा रहा है…`
- **mr** मराठी: `रद्द केलेली फाइल सोडली जात आहे…`
- **ja** 日本語: `キャンセルしたファイルの処理を終えています…`
- **zh-Hans** 简体中文: `正在释放你取消的文件…`

### `impbusy.open`

- **en** (source, Claude's): Opening the zip…
- **es** Español: `Abriendo el zip…`
- **fr** Français: `Ouverture du zip…`
- **de** Deutsch: `Die ZIP-Datei wird geöffnet…`
- **it** Italiano: `Apertura dello zip…`
- **pt** Português: `A abrir o zip…`
- **nl** Nederlands: `Het zip-bestand wordt geopend…`
- **pl** Polski: `Otwieranie pliku zip…`
- **ru** Русский: `Открываем zip-архив…`
- **tr** Türkçe: `Zip dosyası açılıyor…`
- **ar** العربية: `جارٍ فتح ملف zip…`
- **hi** हिन्दी: `zip खोली जा रही है…`
- **mr** मराठी: `zip उघडत आहे…`
- **ja** 日本語: `zip を開いています…`
- **zh-Hans** 简体中文: `正在打开 zip…`

### `impbusy.load`

- **en** (source, Claude's): Loading the reader for this kind of file…
- **es** Español: `Cargando el lector para este tipo de archivo…`
- **fr** Français: `Chargement du lecteur pour ce type de fichier…`
- **de** Deutsch: `Das Leseprogramm für diese Dateiart wird geladen…`
- **it** Italiano: `Caricamento del lettore per questo tipo di file…`
- **pt** Português: `A carregar o leitor para este tipo de ficheiro…`
- **nl** Nederlands: `De lezer voor dit soort bestand wordt geladen…`
- **pl** Polski: `Wczytywanie czytnika dla tego rodzaju pliku…`
- **ru** Русский: `Загружаем средство чтения для файлов этого типа…`
- **tr** Türkçe: `Bu dosya türünün okuyucusu yükleniyor…`
- **ar** العربية: `جارٍ تحميل القارئ لهذا النوع من الملفات…`
- **hi** हिन्दी: `इस तरह की फ़ाइल का रीडर लोड हो रहा है…`
- **mr** मराठी: `या प्रकारच्या फाइलचा रीडर लोड होत आहे…`
- **ja** 日本語: `この種類のファイルの読み取り機能を読み込んでいます…`
- **zh-Hans** 简体中文: `正在加载这类文件的读取器…`

### `impbusy.read`

- **en** (source, Claude's): Reading the file…
- **es** Español: `Leyendo el archivo…`
- **fr** Français: `Lecture du fichier…`
- **de** Deutsch: `Die Datei wird gelesen…`
- **it** Italiano: `Lettura del file…`
- **pt** Português: `A ler o ficheiro…`
- **nl** Nederlands: `Het bestand wordt gelezen…`
- **pl** Polski: `Czytanie pliku…`
- **ru** Русский: `Читаем файл…`
- **tr** Türkçe: `Dosya okunuyor…`
- **ar** العربية: `جارٍ قراءة الملف…`
- **hi** हिन्दी: `फ़ाइल पढ़ी जा रही है…`
- **mr** मराठी: `फाइल वाचत आहे…`
- **ja** 日本語: `ファイルを読んでいます…`
- **zh-Hans** 简体中文: `正在读取文件…`

### `impbusy.convert`

- **en** (source, Claude's): Converting the document…
- **es** Español: `Convirtiendo el documento…`
- **fr** Français: `Conversion du document…`
- **de** Deutsch: `Das Dokument wird umgewandelt…`
- **it** Italiano: `Conversione del documento…`
- **pt** Português: `A converter o documento…`
- **nl** Nederlands: `Het document wordt omgezet…`
- **pl** Polski: `Przekształcanie dokumentu…`
- **ru** Русский: `Преобразуем документ…`
- **tr** Türkçe: `Belge dönüştürülüyor…`
- **ar** العربية: `جارٍ تحويل المستند…`
- **hi** हिन्दी: `डॉक्यूमेंट बदला जा रहा है…`
- **mr** मराठी: `डॉक्युमेंट रूपांतरित होत आहे…`
- **ja** 日本語: `文書を変換しています…`
- **zh-Hans** 简体中文: `正在转换文档…`

### `impbusy.pages`

- **en** (source, Claude's): Reading the pages: {done} of {total}…
- **es** Español: `Leyendo las páginas: {done} de {total}…`
- **fr** Français: `Lecture des pages : {done} sur {total}…`
- **de** Deutsch: `Die Seiten werden gelesen: {done} von {total}…`
- **it** Italiano: `Lettura delle pagine: {done} di {total}…`
- **pt** Português: `A ler as páginas: {done} de {total}…`
- **nl** Nederlands: `De pagina’s worden gelezen: {done} van {total}…`
- **pl** Polski: `Czytanie stron: {done} z {total}…`
- **ru** Русский: `Читаем страницы: {done} из {total}…`
- **tr** Türkçe: `Sayfalar okunuyor: {done} / {total}…`
- **ar** العربية: `جارٍ قراءة الصفحات: {done} من {total}…`
- **hi** हिन्दी: `पेज पढ़े जा रहे हैं: {total} में से {done}…`
- **mr** मराठी: `पाने वाचत आहे: {total} पैकी {done}…`
- **ja** 日本語: `ページを読んでいます：{done} / {total}…`
- **zh-Hans** 简体中文: `正在读取页面：{done} / {total}…`

### `impbusy.build`

- **en** (source, Claude's): Building the chapters…
- **es** Español: `Creando los capítulos…`
- **fr** Français: `Création des chapitres…`
- **de** Deutsch: `Die Kapitel werden angelegt…`
- **it** Italiano: `Creazione dei capitoli…`
- **pt** Português: `A criar os capítulos…`
- **nl** Nederlands: `De hoofdstukken worden gemaakt…`
- **pl** Polski: `Tworzenie rozdziałów…`
- **ru** Русский: `Создаём главы…`
- **tr** Türkçe: `Bölümler oluşturuluyor…`
- **ar** العربية: `جارٍ إنشاء الفصول…`
- **hi** हिन्दी: `अध्याय बनाए जा रहे हैं…`
- **mr** मराठी: `प्रकरणे तयार होत आहेत…`
- **ja** 日本語: `章を作成しています…`
- **zh-Hans** 简体中文: `正在创建章节…`

### `impbusy.save`

- **en** (source, Claude's): Saving the book…
- **es** Español: `Guardando el libro…`
- **fr** Français: `Enregistrement du livre…`
- **de** Deutsch: `Das Buch wird gespeichert…`
- **it** Italiano: `Salvataggio del libro…`
- **pt** Português: `A guardar o livro…`
- **nl** Nederlands: `Het boek wordt opgeslagen…`
- **pl** Polski: `Zapisywanie książki…`
- **ru** Русский: `Сохраняем книгу…`
- **tr** Türkçe: `Kitap kaydediliyor…`
- **ar** العربية: `جارٍ حفظ الكتاب…`
- **hi** हिन्दी: `किताब सेव हो रही है…`
- **mr** मराठी: `पुस्तक सेव्ह होत आहे…`
- **ja** 日本語: `本を保存しています…`
- **zh-Hans** 简体中文: `正在保存书…`

## 17. Your own trim size and the page rulers (19 keys, 2026-11-30) — signed off (blanket, 2026-11-30)

> **Status: SIGNED OFF. Blanket sign-off by V, 2026-11-30, not a per-string read.** The drafts are Claude's; no native speaker reviewed them. The "UNSIGNED" and "not approved" wording below is the drafting note as it was written, and is superseded by this line.

The writer's own trim size (Export → Print: the entry under the trim grid) and the page rulers on the Print Interior
View (V's approval, 2026-11-30; `client/index.html` `BEUK:customtrim`). Its 19 keys sit in `client/index.html` `UI_STRINGS`:
the `BEUK:customtrim strings` block (`CUSTOMTRIM_STRINGS`, English and the 12 packs beside it, right after the
`BEUK:bookviewer` block) and, for Hindi and Marathi, the `BEUK:ui-hi-mr` block, after `bv.part`. **English is Claude's,
for V to confirm in the PR. All 14 other languages below are drafts written by Claude by hand: not approved, not read by a
native speaker.** No translation service or API was called. The section number may change when another branch's section 14
merges first.

What each one is:

- `trim.customH`: the heading of the entry under the trim grid in Export → Print, the trim grid's group label while the book has its own size, and the Print Interior View's trim list group for it.
- `trim.width`: the width field's label.
- `trim.height`: the height field's label.
- `trim.unit`: the unit choice's label (in, mm, cm).
- `trim.use`: the button that makes the typed size the book's trim (Enter in a field does the same).
- `trim.storeNote`: under the entry while the book has its own size, under its button in the trim grid, and in the print preflight's facts line: where to find out which stores print it. "Store-ready?" is the name of the store check's button (`store.btn`); each draft quotes its own language's `store.btn`.
- `trim.badNumber`: when a width or height is empty, not a number, zero or less.
- `trim.badRange`: when a side is outside 2–24 in. `{min}` and `{max}` are the bounds in the unit chosen, with its symbol ("2 in", "50.8 mm", "5.08 cm").
- `trim.standard`: when the size typed is one of the 24 standard trims: that trim is chosen. `{trim}` is its label ("6 × 9 in").
- `trim.chosen`: when the size typed becomes the book's trim. `{trim}` is its label ("148 × 210 mm (5.827 × 8.268 in)"). `trim.storeNote` follows it.
- `ruler.group`: the rulers' name for a screen reader (a group). `{size}` is the trim's label.
- `ruler.page`: the line above the top ruler: the page's size. `{size}` is the trim's label.
- `ruler.unit`: the unit the rulers and the margin fields measure in: shown in the rulers' corner, as the inch choice in the unit list, and after each handle's value for a screen reader. Each draft is its pack's own word for inches in `print.mInside` (hi and mr keep `in`, as their packs do).
- `ruler.top`: the top margin handle's name for a screen reader, with its value. `{v}` is the value in inches ("0.6").
- `ruler.bottom`: the bottom (foot) margin handle's name, with its value.
- `ruler.inside`: the inside (gutter) margin handle's name, with its value.
- `ruler.outside`: the outside margin handle's name, with its value.
- `exp.rectoDescRtl` (added in review, 2026-11-30): the line under "Chapters open on a recto page" in a right-to-left book, where the odd (recto) pages are the left-hand ones; `exp.rectoDesc` ("Odd (right-hand) page starts…") stays for every other book. Each draft is its pack's own `exp.rectoDesc` with the side changed and the right-to-left book named.
- `ruler.hint`: the line under the guides' hint in the Print Interior View, shown with the rulers (the Guides switch hides both).

How the drafts were made:

- Placeholders (`{min}`, `{max}`, `{trim}`, `{size}`, `{v}`) byte for byte, each once.
- The margin names follow each pack's `print.mInside` / `print.mOutside` / `print.mTop` / `print.mBottom` words (the gutter
  word in brackets as there), "Custom" is each pack's `print.marginsCustom`, the trim word each pack's `piv.trim` /
  `store.c.trim.name`, and the store check's name each pack's `store.btn`, quoted as that language quotes.
- Each language's address form as its neighbouring strings use it (*tú* in Spanish, *vous* in French, *Sie* in German,
  *tu* in Italian, *u* in Dutch; pt follows the pt-PT words its pack uses).

Points worth a look:

- **pl** and **ru** put the inch value in the genitive (`{v} cala`, `{v} дюйма`), which reads right for the fractional
  values a margin has (0.625); a whole number (1, 2, 3) would want another form. The native reader decides.
- **ja** and **zh-Hans** call a trim 判型 / 开本 here, as their store-check strings do, where `piv.trim` says 仕上がりサイズ /
  裁切尺寸.
- **mr** treats ट्रिम as feminine, as its `store.c.trim.okCustom` does.

### `exp.rectoDescRtl`

- **en** (source, Claude's): Odd (left-hand, in a right-to-left book) page starts, the trade hardback convention — a blank verso is inserted when a chapter would land on one.
- **es** Español: `Comienzos en página impar (la izquierda, en un libro de derecha a izquierda), la convención de la tapa dura — se inserta un verso en blanco cuando un capítulo caería en una.`
- **fr** Français: `Départs en page impaire (celle de gauche, dans un livre de droite à gauche), la convention du livre relié — un verso blanc est inséré quand un chapitre tomberait dessus.`
- **de** Deutsch: `Anfänge auf der ungeraden Seite (in einem Buch von rechts nach links die linke), die Konvention des gebundenen Buches — eine leere Verso-Seite wird eingefügt, wenn ein Kapitel darauf landen würde.`
- **it** Italiano: `Inizi sulla pagina dispari (la sinistra, in un libro da destra a sinistra), la convenzione dell'edizione rilegata — viene inserito un verso vuoto quando un capitolo vi cadrebbe sopra.`
- **pt** Português: `Inícios na página ímpar (a esquerda, num livro da direita para a esquerda), a convenção da capa dura — é inserido um verso em branco quando um capítulo cairia nele.`
- **nl** Nederlands: `Aanvangen op de oneven pagina (de linker, in een boek van rechts naar links), de conventie van het gebonden boek — er wordt een blanco verso ingevoegd als een hoofdstuk daarop zou vallen.`
- **pl** Polski: `Początki na nieparzystej stronie (w książce czytanej od prawej do lewej — lewej), konwencja wydania w twardej oprawie — pusta strona verso jest wstawiana, gdy rozdział miałby na niej wylądować.`
- **ru** Русский: `Начала на нечётной странице (в книге справа налево — левой), конвенция издания в твёрдом переплёте — пустая оборотная страница вставляется, когда глава попала бы на неё.`
- **tr** Türkçe: `Ciltli kitap geleneği olan tek sayfa başlangıçları (sağdan sola bir kitapta sol sayfa) — bir bölüm oraya düşecek olursa boş bir verso eklenir.`
- **ar** العربية: `بدايات في الصفحة الفردية (اليسرى، في كتاب من اليمين إلى اليسار)، تقليد الطبعات المجلدة — تُدرج صفحة ظهر فارغة حين يقع فصل عليها.`
- **hi** हिन्दी: `विषम पेज से शुरुआत (दाएँ से बाएँ पढ़ी जाने वाली किताब में बाएँ हाथ वाला पेज), हार्डबैक किताबों की परंपरा — अगर कोई अध्याय सम पेज पर पड़ता, तो एक खाली पेज जोड़ दिया जाता है।`
- **mr** मराठी: `विषम पानावर सुरुवात (उजवीकडून डावीकडे वाचायच्या पुस्तकात डाव्या बाजूचे पान), हार्डबॅक पुस्तकांची रूढ पद्धत — एखादे प्रकरण सम पानावर सुरू होणार असेल तर तिथे एक कोरे पान घातले जाते.`
- **ja** 日本語: `ハードカバーの慣習である奇数ページ始まり（右から左へ読む本では左ページ） — 章が偶数ページに来る場合は空白のページが挿入されます。`
- **zh-Hans** 简体中文: `精装书的惯例：在奇数页开始（从右向左阅读的书中为左页） — 当章节会落在偶数页时，会插入一个空白页。`

### `trim.customH`

- **en** (source, Claude's): Your own size
- **es** Español: `Tu propio tamaño`
- **fr** Français: `Votre propre format`
- **de** Deutsch: `Eigenes Format`
- **it** Italiano: `Il tuo formato`
- **pt** Português: `Formato próprio`
- **nl** Nederlands: `Eigen formaat`
- **pl** Polski: `Własny format`
- **ru** Русский: `Свой формат`
- **tr** Türkçe: `Kendi boyutunuz`
- **ar** العربية: `مقاسك الخاص`
- **hi** हिन्दी: `आपका अपना साइज़`
- **mr** मराठी: `तुमचा स्वतःचा आकार`
- **ja** 日本語: `任意のサイズ`
- **zh-Hans** 简体中文: `自定义尺寸`

### `trim.width`

- **en** (source, Claude's): Width
- **es** Español: `Ancho`
- **fr** Français: `Largeur`
- **de** Deutsch: `Breite`
- **it** Italiano: `Larghezza`
- **pt** Português: `Largura`
- **nl** Nederlands: `Breedte`
- **pl** Polski: `Szerokość`
- **ru** Русский: `Ширина`
- **tr** Türkçe: `Genişlik`
- **ar** العربية: `العرض`
- **hi** हिन्दी: `चौड़ाई`
- **mr** मराठी: `रुंदी`
- **ja** 日本語: `幅`
- **zh-Hans** 简体中文: `宽度`

### `trim.height`

- **en** (source, Claude's): Height
- **es** Español: `Alto`
- **fr** Français: `Hauteur`
- **de** Deutsch: `Höhe`
- **it** Italiano: `Altezza`
- **pt** Português: `Altura`
- **nl** Nederlands: `Hoogte`
- **pl** Polski: `Wysokość`
- **ru** Русский: `Высота`
- **tr** Türkçe: `Yükseklik`
- **ar** العربية: `الارتفاع`
- **hi** हिन्दी: `ऊँचाई`
- **mr** मराठी: `उंची`
- **ja** 日本語: `高さ`
- **zh-Hans** 简体中文: `高度`

### `trim.unit`

- **en** (source, Claude's): Unit
- **es** Español: `Unidad`
- **fr** Français: `Unité`
- **de** Deutsch: `Einheit`
- **it** Italiano: `Unità`
- **pt** Português: `Unidade`
- **nl** Nederlands: `Eenheid`
- **pl** Polski: `Jednostka`
- **ru** Русский: `Единица`
- **tr** Türkçe: `Birim`
- **ar** العربية: `الوحدة`
- **hi** हिन्दी: `इकाई`
- **mr** मराठी: `एकक`
- **ja** 日本語: `単位`
- **zh-Hans** 简体中文: `单位`

### `trim.use`

- **en** (source, Claude's): Use this size
- **es** Español: `Usar este tamaño`
- **fr** Français: `Utiliser ce format`
- **de** Deutsch: `Dieses Format verwenden`
- **it** Italiano: `Usa questo formato`
- **pt** Português: `Usar este formato`
- **nl** Nederlands: `Dit formaat gebruiken`
- **pl** Polski: `Użyj tego formatu`
- **ru** Русский: `Использовать этот формат`
- **tr** Türkçe: `Bu boyutu kullan`
- **ar** العربية: `استخدم هذا المقاس`
- **hi** हिन्दी: `यह साइज़ इस्तेमाल करें`
- **mr** मराठी: `हा आकार वापरा`
- **ja** 日本語: `このサイズを使う`
- **zh-Hans** 简体中文: `使用此尺寸`

### `trim.storeNote`

- **en** (source, Claude's): Store-ready? says, store by store, whether this size prints there.
- **es** Español: `«¿Listo para la tienda?» dice, tienda por tienda, si imprime este tamaño.`
- **fr** Français: `« Prêt pour la boutique ? » indique, boutique par boutique, si ce format s’imprime.`
- **de** Deutsch: `„Bereit für den Shop?“ sagt Ihnen für jeden Shop, ob er dieses Format druckt.`
- **it** Italiano: `«Pronto per lo store?» ti dice, store per store, se stampa questo formato.`
- **pt** Português: `«Pronto para a loja?» diz, loja a loja, se este formato é impresso.`
- **nl** Nederlands: `‘Klaar voor de winkel?’ zegt per winkel of dit formaat gedrukt wordt.`
- **pl** Polski: `„Gotowe dla sklepu?” mówi dla każdego sklepu, czy drukuje ten format.`
- **ru** Русский: `«Готово для магазина?» скажет по каждому магазину, печатает ли он этот формат.`
- **tr** Türkçe: `“Mağazaya hazır mı?” her mağaza için bu boyutu basıp basmadığını söyler.`
- **ar** العربية: `«جاهز للمتجر؟» يخبرك، متجرًا متجرًا، هل يطبع هذا المقاس.`
- **hi** हिन्दी: `“स्टोर के लिए तैयार?” हर स्टोर के लिए बताता है कि वह यह साइज़ छापता है या नहीं।`
- **mr** मराठी: `“स्टोअरसाठी तयार?” प्रत्येक स्टोअरसाठी सांगते की तो हा आकार छापतो की नाही.`
- **ja** 日本語: `「ストア入稿OK？」で、このサイズを印刷できるかをストアごとに確認できます。`
- **zh-Hans** 简体中文: `“可以上架了吗？”会逐个商店告诉你是否印刷此尺寸。`

### `trim.badNumber`

- **en** (source, Claude's): Type the width and the height as numbers greater than zero.
- **es** Español: `Escribe el ancho y el alto como números mayores que cero.`
- **fr** Français: `Saisissez la largeur et la hauteur en nombres supérieurs à zéro.`
- **de** Deutsch: `Geben Sie Breite und Höhe als Zahlen größer als null ein.`
- **it** Italiano: `Scrivi la larghezza e l’altezza come numeri maggiori di zero.`
- **pt** Português: `Escreva a largura e a altura como números maiores do que zero.`
- **nl** Nederlands: `Typ de breedte en de hoogte als getallen groter dan nul.`
- **pl** Polski: `Wpisz szerokość i wysokość jako liczby większe od zera.`
- **ru** Русский: `Введите ширину и высоту числами больше нуля.`
- **tr** Türkçe: `Genişliği ve yüksekliği sıfırdan büyük sayılar olarak yazın.`
- **ar** العربية: `اكتب العرض والارتفاع أرقامًا أكبر من الصفر.`
- **hi** हिन्दी: `चौड़ाई और ऊँचाई शून्य से बड़ी संख्याओं में लिखें।`
- **mr** मराठी: `रुंदी आणि उंची शून्यापेक्षा मोठ्या संख्यांत लिहा.`
- **ja** 日本語: `幅と高さを 0 より大きい数値で入力してください。`
- **zh-Hans** 简体中文: `请以大于零的数字输入宽度和高度。`

### `trim.badRange`

- **en** (source, Claude's): A page can be {min} to {max} on each side.
- **es** Español: `Cada lado de una página puede medir de {min} a {max}.`
- **fr** Français: `Chaque côté d’une page peut mesurer de {min} à {max}.`
- **de** Deutsch: `Jede Kante einer Seite kann {min} bis {max} messen.`
- **it** Italiano: `Ogni lato di una pagina può misurare da {min} a {max}.`
- **pt** Português: `Cada lado de uma página pode ter de {min} a {max}.`
- **nl** Nederlands: `Elke kant van een pagina kan {min} tot {max} zijn.`
- **pl** Polski: `Każdy bok strony może mieć od {min} do {max}.`
- **ru** Русский: `Каждая сторона страницы может быть от {min} до {max}.`
- **tr** Türkçe: `Bir sayfanın her kenarı {min} ile {max} arasında olabilir.`
- **ar** العربية: `يمكن أن يكون كل جانب من الصفحة من {min} إلى {max}.`
- **hi** हिन्दी: `पेज की हर भुजा {min} से {max} तक हो सकती है।`
- **mr** मराठी: `पानाची प्रत्येक बाजू {min} ते {max} असू शकते.`
- **ja** 日本語: `ページの各辺は {min}～{max} にできます。`
- **zh-Hans** 简体中文: `页面每条边可为 {min} 至 {max}。`

### `trim.standard`

- **en** (source, Claude's): {trim} is one of the standard trims, so that trim is chosen.
- **es** Español: `{trim} es uno de los cortes estándar, así que se elige ese corte.`
- **fr** Français: `{trim} est l’un des formats standard : ce format est choisi.`
- **de** Deutsch: `{trim} ist eines der Standardformate; dieses Format wird gewählt.`
- **it** Italiano: `{trim} è uno dei formati standard, quindi viene scelto quel formato.`
- **pt** Português: `{trim} é um dos formatos padrão, por isso é esse o formato escolhido.`
- **nl** Nederlands: `{trim} is een van de standaardformaten, dus dat formaat is gekozen.`
- **pl** Polski: `{trim} to jeden ze standardowych formatów, więc wybrano ten format.`
- **ru** Русский: `{trim} — один из стандартных форматов, поэтому выбран он.`
- **tr** Türkçe: `{trim} standart kesimlerden biri; bu yüzden o kesim seçildi.`
- **ar** العربية: `{trim} من المقاسات القياسية، لذلك اختير هذا المقاس.`
- **hi** हिन्दी: `{trim} स्टैंडर्ड ट्रिम में से एक है, इसलिए वही ट्रिम चुना गया है।`
- **mr** मराठी: `{trim} ही प्रमाणित ट्रिमपैकी एक आहे, म्हणून तीच ट्रिम निवडली आहे.`
- **ja** 日本語: `{trim} は標準の判型の一つなので、その判型を選びました。`
- **zh-Hans** 简体中文: `{trim} 是标准开本之一，因此已选择该开本。`

### `trim.chosen`

- **en** (source, Claude's): {trim} is the book's trim now.
- **es** Español: `{trim} es ahora el corte del libro.`
- **fr** Français: `{trim} est désormais le format du livre.`
- **de** Deutsch: `{trim} ist jetzt das Format des Buchs.`
- **it** Italiano: `{trim} è ora il formato del libro.`
- **pt** Português: `{trim} é agora o formato do livro.`
- **nl** Nederlands: `{trim} is nu het formaat van het boek.`
- **pl** Polski: `{trim} jest teraz formatem książki.`
- **ru** Русский: `{trim} — теперь формат книги.`
- **tr** Türkçe: `{trim} artık kitabın kesim boyutu.`
- **ar** العربية: `{trim} هو الآن مقاس قص الكتاب.`
- **hi** हिन्दी: `{trim} अब किताब का ट्रिम है।`
- **mr** मराठी: `{trim} ही आता पुस्तकाची ट्रिम आहे.`
- **ja** 日本語: `{trim} が本の判型になりました。`
- **zh-Hans** 简体中文: `{trim} 现在是本书的开本。`

### `ruler.group`

- **en** (source, Claude's): Page rulers for a {size} page, in inches
- **es** Español: `Reglas de página para una página de {size}, en pulgadas`
- **fr** Français: `Règles de la page pour une page de {size}, en pouces`
- **de** Deutsch: `Seitenlineale für eine Seite von {size}, in Zoll`
- **it** Italiano: `Righelli per una pagina di {size}, in pollici`
- **pt** Português: `Réguas para uma página de {size}, em polegadas`
- **nl** Nederlands: `Linialen voor een pagina van {size}, in inch`
- **pl** Polski: `Linijki dla strony {size}, w calach`
- **ru** Русский: `Линейки для страницы {size}, в дюймах`
- **tr** Türkçe: `{size} sayfa için cetveller, inç cinsinden`
- **ar** العربية: `مساطر لصفحة مقاسها {size}، بالبوصة`
- **hi** हिन्दी: `{size} पेज के रूलर, इंच में`
- **mr** मराठी: `{size} पानासाठी रूलर, इंचांत`
- **ja** 日本語: `{size} のページのルーラー（インチ）`
- **zh-Hans** 简体中文: `{size} 页面的标尺（英寸）`

### `ruler.page`

- **en** (source, Claude's): Page {size}
- **es** Español: `Página {size}`
- **fr** Français: `Page {size}`
- **de** Deutsch: `Seite {size}`
- **it** Italiano: `Pagina {size}`
- **pt** Português: `Página {size}`
- **nl** Nederlands: `Pagina {size}`
- **pl** Polski: `Strona {size}`
- **ru** Русский: `Страница {size}`
- **tr** Türkçe: `Sayfa {size}`
- **ar** العربية: `الصفحة {size}`
- **hi** हिन्दी: `पेज {size}`
- **mr** मराठी: `पान {size}`
- **ja** 日本語: `ページ {size}`
- **zh-Hans** 简体中文: `页面 {size}`

### `ruler.unit`

- **en** (source, Claude's): in
- **es** Español: `pulg.`
- **fr** Français: `po`
- **de** Deutsch: `Zoll`
- **it** Italiano: `poll.`
- **pt** Português: `pol.`
- **nl** Nederlands: `inch`
- **pl** Polski: `cale`
- **ru** Русский: `дюймы`
- **tr** Türkçe: `inç`
- **ar** العربية: `بوصة`
- **hi** हिन्दी: `in`
- **mr** मराठी: `in`
- **ja** 日本語: `インチ`
- **zh-Hans** 简体中文: `英寸`

### `ruler.top`

- **en** (source, Claude's): Top margin, {v} in
- **es** Español: `Margen superior, {v} pulg.`
- **fr** Français: `Marge supérieure, {v} po`
- **de** Deutsch: `Oberer Rand, {v} Zoll`
- **it** Italiano: `Margine superiore, {v} poll.`
- **pt** Português: `Margem superior, {v} pol.`
- **nl** Nederlands: `Bovenmarge, {v} inch`
- **pl** Polski: `Margines górny, {v} cala`
- **ru** Русский: `Верхнее поле, {v} дюйма`
- **tr** Türkçe: `Üst kenar boşluğu, {v} inç`
- **ar** العربية: `الهامش العلوي، {v} بوصة`
- **hi** हिन्दी: `ऊपर का हाशिया, {v} in`
- **mr** मराठी: `वरचा समास, {v} in`
- **ja** 日本語: `上の余白、{v} インチ`
- **zh-Hans** 简体中文: `上边距，{v} 英寸`

### `ruler.bottom`

- **en** (source, Claude's): Bottom margin (foot), {v} in
- **es** Español: `Margen inferior (pie), {v} pulg.`
- **fr** Français: `Marge inférieure (pied), {v} po`
- **de** Deutsch: `Unterer Rand (Fuß), {v} Zoll`
- **it** Italiano: `Margine inferiore (piede), {v} poll.`
- **pt** Português: `Margem inferior (pé), {v} pol.`
- **nl** Nederlands: `Ondermarge (voet), {v} inch`
- **pl** Polski: `Margines dolny (stopka), {v} cala`
- **ru** Русский: `Нижнее поле (подвал), {v} дюйма`
- **tr** Türkçe: `Alt kenar boşluğu (dip), {v} inç`
- **ar** العربية: `الهامش السفلي (التذييل)، {v} بوصة`
- **hi** हिन्दी: `नीचे का हाशिया, {v} in`
- **mr** मराठी: `तळाचा समास, {v} in`
- **ja** 日本語: `下の余白（フッター）、{v} インチ`
- **zh-Hans** 简体中文: `下边距（页脚），{v} 英寸`

### `ruler.inside`

- **en** (source, Claude's): Inside margin (gutter), {v} in
- **es** Español: `Margen interior (lomo), {v} pulg.`
- **fr** Français: `Marge intérieure (gouttière), {v} po`
- **de** Deutsch: `Innenrand (Bundsteg), {v} Zoll`
- **it** Italiano: `Margine interno (cucitura), {v} poll.`
- **pt** Português: `Margem interna (lombada), {v} pol.`
- **nl** Nederlands: `Binnenmarge (rug), {v} inch`
- **pl** Polski: `Margines wewnętrzny (grzbiet), {v} cala`
- **ru** Русский: `Внутреннее поле (корешок), {v} дюйма`
- **tr** Türkçe: `İç kenar boşluğu (sırt), {v} inç`
- **ar** العربية: `الهامش الداخلي (التجليد)، {v} بوصة`
- **hi** हिन्दी: `अंदर का हाशिया (गटर), {v} in`
- **mr** मराठी: `आतील समास (गटर), {v} in`
- **ja** 日本語: `内側の余白（のど）、{v} インチ`
- **zh-Hans** 简体中文: `内侧边距（订口），{v} 英寸`

### `ruler.outside`

- **en** (source, Claude's): Outside margin, {v} in
- **es** Español: `Margen exterior, {v} pulg.`
- **fr** Français: `Marge extérieure, {v} po`
- **de** Deutsch: `Außenrand, {v} Zoll`
- **it** Italiano: `Margine esterno, {v} poll.`
- **pt** Português: `Margem externa, {v} pol.`
- **nl** Nederlands: `Buitenmarge, {v} inch`
- **pl** Polski: `Margines zewnętrzny, {v} cala`
- **ru** Русский: `Внешнее поле, {v} дюйма`
- **tr** Türkçe: `Dış kenar boşluğu, {v} inç`
- **ar** العربية: `الهامش الخارجي، {v} بوصة`
- **hi** हिन्दी: `बाहर का हाशिया, {v} in`
- **mr** मराठी: `बाहेरील समास, {v} in`
- **ja** 日本語: `外側の余白、{v} インチ`
- **zh-Hans** 简体中文: `外侧边距，{v} 英寸`

### `ruler.hint`

- **en** (source, Claude's): Drag a handle on the rulers, or focus it and use the arrow keys, to set that margin. The margins switch to Custom.
- **es** Español: `Arrastra un tirador de las reglas, o selecciónalo y usa las flechas, para fijar ese margen. Los márgenes pasan a Personalizado.`
- **fr** Français: `Faites glisser une poignée des règles, ou sélectionnez-la et utilisez les flèches, pour régler cette marge. Les marges passent en Personnalisées.`
- **de** Deutsch: `Ziehen Sie einen Griff auf den Linealen oder wählen Sie ihn aus und nutzen Sie die Pfeiltasten, um diesen Rand einzustellen. Die Ränder wechseln zu Benutzerdefiniert.`
- **it** Italiano: `Trascina una maniglia sui righelli, oppure selezionala e usa le frecce, per impostare quel margine. I margini passano a Personalizzati.`
- **pt** Português: `Arraste uma pega das réguas, ou selecione-a e use as setas, para definir essa margem. As margens passam a Personalizado.`
- **nl** Nederlands: `Sleep een greep op de linialen, of selecteer hem en gebruik de pijltoetsen, om die marge in te stellen. De marges gaan naar Aangepast.`
- **pl** Polski: `Przeciągnij uchwyt na linijkach albo zaznacz go i użyj strzałek, aby ustawić ten margines. Marginesy przechodzą na Własne.`
- **ru** Русский: `Перетащите маркер на линейке или выберите его и используйте стрелки, чтобы задать это поле. Поля переключатся на «Свои».`
- **tr** Türkçe: `O kenar boşluğunu ayarlamak için cetvellerdeki bir tutamacı sürükleyin ya da seçip ok tuşlarını kullanın. Kenar boşlukları Özel’e geçer.`
- **ar** العربية: `اسحب مقبضًا على المساطر، أو حدّده واستخدم مفاتيح الأسهم، لضبط ذلك الهامش. تتحوّل الهوامش إلى مخصّص.`
- **hi** हिन्दी: `वह हाशिया तय करने के लिए रूलर पर कोई हैंडल खींचें, या उसे चुनकर तीर वाली कुंजियाँ इस्तेमाल करें। हाशिये ‘अपने हिसाब से’ पर चले जाते हैं।`
- **mr** मराठी: `तो समास ठरवण्यासाठी रूलरवरचे हँडल ओढा, किंवा ते निवडून बाण-कळा वापरा. समास ‘स्वतःचे’ वर जातात.`
- **ja** 日本語: `ルーラーのハンドルをドラッグするか、選択して矢印キーを使うと、その余白を設定できます。余白はカスタムに切り替わります。`
- **zh-Hans** 简体中文: `拖动标尺上的手柄，或选中后使用方向键，即可设置该边距。边距会切换为自定义。`

## 18. The indent ruler (5 keys, 2026-11-30) — signed off (blanket, 2026-11-30)

> **Status: SIGNED OFF. Blanket sign-off by V, 2026-11-30, not a per-string read.** The drafts are Claude's; no native speaker reviewed them. The "UNSIGNED" and "not approved" wording below is the drafting note as it was written, and is superseded by this line.

The ruler above the writing page in Studio 2.0 (`studio/src/editor/IndentRuler.tsx`; V's ruling, 2026-11-30: one
first-line marker that sets the BOOK's indent, any value) and the Style tab's Indent Depth list when the book's
depth is none of its four (`client/index.html` `syncIndentDepthSelect`). Its 5 keys sit in `client/index.html`
`UI_STRINGS`: the `BEUK:indentruler` block (`INDENTRULER_STRINGS`, English and the 12 packs beside it, right after the
`BEUK:bookviewer` block) and, for Hindi and Marathi, the `BEUK:ui-hi-mr` block, after `bv.part`. **English is
Claude's (the brief's "Custom: 1.75em" for `type.indentCustom`), for V to confirm in the PR. All 14 other languages
below are drafts written by Claude by hand: not approved, not read by a native speaker.** No translation service or
API was called. Numbered 18 after main's sections 14 to 17. Its keys are `indentRuler.*`: the page rulers of section 17 use `ruler.*`, and their `ruler.hint` would have replaced this one's.

What each one is:

- `indentRuler.label`: the ruler's name for a screen reader (the strip is a group). Never shown on screen.
- `indentRuler.marker`: the first-line marker's name, with its value (`{v}`, e.g. "1.75 em"). The marker is a slider; its
  value is also its aria-valuetext.
- `indentRuler.hint`: the marker's tooltip.
- `indentRuler.blockNote`: shown under the ruler, and tied to the disabled marker, when the book's paragraphs are spaced.
  `{indent}`, `{tab}` and `{section}` are filled with each pack's own `type.paraIndent`, `tab.type` and
  `type.rhythmH`, so the note names the controls exactly as the Style tab does.
- `type.indentCustom`: the Style tab's Indent Depth list, the entry for a depth that is none of its four (`{v}`, e.g.
  "1.75 em").

How the drafts were made:

- Placeholders byte for byte, each once; a test checks every language (`studio/test/indent-ruler-strings.test.ts`).
- "Custom" is each pack's word in `print.marginsCustom` / `covermk.wrap.paperCustom`, agreeing with the language's
  word for the indent (es *sangría*: personalizada; it *rientro*: personalizzato; ru *отступ*: свой).
- The indent's name is each pack's from `type.paraIndent` (es *sangría de primera línea*, fr *renfoncement*, de
  *Erstzeileneinzug*, ru *красная строка*, mr *समास*, zh-Hans *首行缩进*…); each language's address form and quote marks
  follow its neighbouring 1.0 strings.
- **ar** writes the path {tab} ← {section} with the left arrow, as the Arabic pack's `goals.planMath` does.

Points worth a look:

- **ru** `indentRuler.marker` says only *Красная строка* (the indent itself), the pack's own word for it.
- **ja** `indentRuler.hint` is two sentences ("…使います。…従います。"); one is possible.

### `indentRuler.label`

- **en** (source, Claude's): First-line indent ruler
- **es** Español: `Regla de sangría de primera línea`
- **fr** Français: `Règle du renfoncement de première ligne`
- **de** Deutsch: `Lineal für den Erstzeileneinzug`
- **it** Italiano: `Righello del rientro della prima riga`
- **pt** Português: `Régua do avanço da primeira linha`
- **nl** Nederlands: `Liniaal voor de inspringing van de eerste regel`
- **pl** Polski: `Linijka wcięcia pierwszego wiersza`
- **ru** Русский: `Линейка красной строки`
- **tr** Türkçe: `İlk satır girintisi cetveli`
- **ar** العربية: `مسطرة المسافة البادئة للسطر الأول`
- **hi** हिन्दी: `पहली लाइन के इंडेंट का रूलर`
- **mr** मराठी: `पहिल्या ओळीच्या समासाची पट्टी`
- **ja** 日本語: `初行インデントのルーラー`
- **zh-Hans** 简体中文: `首行缩进标尺`

### `indentRuler.marker`

- **en** (source, Claude's): First-line indent: {v}
- **es** Español: `Sangría de primera línea: {v}`
- **fr** Français: `Renfoncement de première ligne : {v}`
- **de** Deutsch: `Erstzeileneinzug: {v}`
- **it** Italiano: `Rientro della prima riga: {v}`
- **pt** Português: `Avanço da primeira linha: {v}`
- **nl** Nederlands: `Inspringing eerste regel: {v}`
- **pl** Polski: `Wcięcie pierwszego wiersza: {v}`
- **ru** Русский: `Красная строка: {v}`
- **tr** Türkçe: `İlk satır girintisi: {v}`
- **ar** العربية: `المسافة البادئة للسطر الأول: {v}`
- **hi** हिन्दी: `पहली लाइन का इंडेंट: {v}`
- **mr** मराठी: `पहिल्या ओळीचा समास: {v}`
- **ja** 日本語: `初行インデント: {v}`
- **zh-Hans** 简体中文: `首行缩进：{v}`

### `indentRuler.hint`

- **en** (source, Claude's): Drag, or use the arrow keys: every paragraph in the book follows.
- **es** Español: `Arrastra o usa las teclas de flecha: todos los párrafos del libro la siguen.`
- **fr** Français: `Faites glisser, ou utilisez les flèches du clavier : tous les paragraphes du livre suivent.`
- **de** Deutsch: `Ziehen Sie, oder nutzen Sie die Pfeiltasten: Jeder Absatz im Buch folgt.`
- **it** Italiano: `Trascina o usa i tasti freccia: tutti i paragrafi del libro lo seguono.`
- **pt** Português: `Arraste ou use as teclas de seta: todos os parágrafos do livro acompanham.`
- **nl** Nederlands: `Sleep, of gebruik de pijltjestoetsen: elke alinea in het boek volgt.`
- **pl** Polski: `Przeciągnij albo użyj strzałek: każdy akapit w książce się dostosuje.`
- **ru** Русский: `Перетащите или используйте клавиши со стрелками — все абзацы книги последуют за ним.`
- **tr** Türkçe: `Sürükleyin ya da ok tuşlarını kullanın: kitaptaki her paragraf buna uyar.`
- **ar** العربية: `اسحب أو استخدم مفاتيح الأسهم: تتبعه كل فقرات الكتاب.`
- **hi** हिन्दी: `खींचें, या तीर वाली कुंजियाँ इस्तेमाल करें: किताब का हर पैराग्राफ़ इसके साथ बदलता है।`
- **mr** मराठी: `ओढा, किंवा बाणांच्या कळा वापरा: पुस्तकातील प्रत्येक परिच्छेद त्याप्रमाणे बदलतो.`
- **ja** 日本語: `ドラッグするか矢印キーを使います。本のすべての段落がこれに従います。`
- **zh-Hans** 简体中文: `拖动或使用方向键：书中每个段落都会随之改变。`

### `indentRuler.blockNote`

- **en** (source, Claude's): This book spaces its paragraphs instead of indenting them. To indent them, choose “{indent}” in {tab} → {section}.
- **es** Español: `Este libro separa sus párrafos con espacio en lugar de sangrarlos. Para sangrarlos, elige «{indent}» en {tab} → {section}.`
- **fr** Français: `Ce livre espace ses paragraphes au lieu de les renfoncer. Pour les renfoncer, choisissez « {indent} » dans {tab} → {section}.`
- **de** Deutsch: `Dieses Buch trennt seine Absätze durch Abstand statt durch Einzug. Um sie einzurücken, wählen Sie „{indent}“ unter {tab} → {section}.`
- **it** Italiano: `Questo libro separa i paragrafi con uno spazio invece di rientrarli. Per rientrarli, scegli «{indent}» in {tab} → {section}.`
- **pt** Português: `Este livro separa os parágrafos com espaço em vez de os avançar. Para os avançar, escolha «{indent}» em {tab} → {section}.`
- **nl** Nederlands: `Dit boek scheidt zijn alinea’s met witruimte in plaats van ze te laten inspringen. Kies „{indent}” in {tab} → {section} om ze te laten inspringen.`
- **pl** Polski: `Ta książka oddziela akapity odstępem zamiast wcięcia. Aby je wciąć, wybierz „{indent}” w {tab} → {section}.`
- **ru** Русский: `В этой книге абзацы разделены интервалом, а не красной строкой. Чтобы сделать отступ, выберите «{indent}» в разделе {tab} → {section}.`
- **tr** Türkçe: `Bu kitap paragraflarını girinti yerine boşlukla ayırıyor. Girinti için {tab} → {section} bölümünde “{indent}” seçeneğini seçin.`
- **ar** العربية: `يفصل هذا الكتاب فقراته بمسافات بدلًا من المسافة البادئة. لإضافة مسافة بادئة، اختر «{indent}» في {tab} ← {section}.`
- **hi** हिन्दी: `यह किताब अपने पैराग्राफ़ों को इंडेंट करने की बजाय उनके बीच जगह छोड़ती है। इंडेंट करने के लिए {tab} → {section} में “{indent}” चुनें।`
- **mr** मराठी: `हे पुस्तक परिच्छेदांना समास देण्याऐवजी त्यांच्यामध्ये मोकळी जागा ठेवते. समास देण्यासाठी {tab} → {section} मध्ये “{indent}” निवडा.`
- **ja** 日本語: `この本は段落をインデントではなく間隔で区切っています。インデントするには、{tab} → {section} で「{indent}」を選びます。`
- **zh-Hans** 简体中文: `本书用段间间距分隔段落，而不是首行缩进。要缩进，请在 {tab} → {section} 中选择“{indent}”。`

### `type.indentCustom`

- **en** (source, Claude's): Custom: {v}
- **es** Español: `Personalizada: {v}`
- **fr** Français: `Personnalisé : {v}`
- **de** Deutsch: `Benutzerdefiniert: {v}`
- **it** Italiano: `Personalizzato: {v}`
- **pt** Português: `Personalizado: {v}`
- **nl** Nederlands: `Aangepast: {v}`
- **pl** Polski: `Własne: {v}`
- **ru** Русский: `Свой: {v}`
- **tr** Türkçe: `Özel: {v}`
- **ar** العربية: `مخصّص: {v}`
- **hi** हिन्दी: `अपने हिसाब से: {v}`
- **mr** मराठी: `स्वतःचे: {v}`
- **ja** 日本語: `カスタム: {v}`
- **zh-Hans** 简体中文: `自定义：{v}`

## 19. The EPUBCheck line on a fail names the version (1 key changed, 2026-11-30) — signed off (blanket, 2026-12-01)

> **Status: SIGNED OFF. Blanket sign-off by V, 2026-12-01, not a per-string read.** The drafts are Claude's; no native speaker reviewed them. The "UNSIGNED" and "not approved" wording below is the drafting note as it was written, and is superseded by this line.

Store-ready's eBook group shows which EPUBCheck judged the book. The pass line (`store.c.epub.ok`) already carried
`{ver}`; the fail line (`store.c.epub.fail`) did not, so a writer with a failing book could not tell which release
had judged it (`client/index.html`, the `store.c.epub.fail` key in every pack). Slice 0 of the store publishing checks
(branch `fix/epubcheck-current`). **English is Claude's, for V to confirm in the PR. All 14 other languages below are
drafts written by Claude by hand: not approved, not read by a native speaker.** No translation service or API was
called. The section number may change when another branch's section 18 merges first.

- `store.c.epub.fail`: the line on the EPUBCheck row when the server's EPUBCheck finished and found a fatal error or an
  error. `{ver}` is the version EPUBCheck itself reports (`checker.checkerVersion` in its JSON), for example `5.4.0`; `{f}` and
  `{e}` are the counts, as before.

How the drafts were made:

- `{ver}` sits right after the word EPUBCheck, as it does in each pack's own `store.c.epub.ok` line; the rest of each
  sentence is the pack's existing wording, unchanged.
- Placeholders (`{ver}`, `{f}`, `{e}`) byte for byte, each once.
- If a report carries no version the page collapses the double space it would leave.

### `store.c.epub.fail`

- **en** (source, Claude's): EPUBCheck {ver} found {f} fatal error(s) and {e} error(s).
- **es** Español: `EPUBCheck {ver} encontró {f} error(es) fatal(es) y {e} error(es).`
- **fr** Français: `EPUBCheck {ver} a trouvé {f} erreur(s) fatale(s) et {e} erreur(s).`
- **de** Deutsch: `EPUBCheck {ver} hat {f} schwere(n) Fehler und {e} Fehler gefunden.`
- **it** Italiano: `EPUBCheck {ver} ha trovato {f} errore/i fatale/i e {e} errore/i.`
- **pt** Português: `O EPUBCheck {ver} encontrou {f} erro(s) fatal(is) e {e} erro(s).`
- **nl** Nederlands: `EPUBCheck {ver} vond {f} fatale fout(en) en {e} fout(en).`
- **pl** Polski: `EPUBCheck {ver} znalazł błędy krytyczne: {f} i błędy: {e}.`
- **ru** Русский: `EPUBCheck {ver} нашёл критических ошибок: {f}, ошибок: {e}.`
- **tr** Türkçe: `EPUBCheck {ver} {f} ölümcül hata ve {e} hata buldu.`
- **ar** العربية: `وجد EPUBCheck {ver} أخطاء قاتلة: {f} وأخطاء: {e}.`
- **hi** हिन्दी: `EPUBCheck {ver} को {f} गंभीर गड़बड़ियाँ और {e} गड़बड़ियाँ मिलीं।`
- **mr** मराठी: `EPUBCheck {ver} ला {f} गंभीर त्रुटी आणि {e} त्रुटी आढळल्या.`
- **ja** 日本語: `EPUBCheck {ver} が致命的エラー {f} 件、エラー {e} 件を見つけました。`
- **zh-Hans** 简体中文: `EPUBCheck {ver} 发现 {f} 个致命错误和 {e} 个错误。`

## 20. KDP's custom paperback trims (3 keys, 2026-11-30) — signed off (blanket, 2026-12-01)

> **Status: SIGNED OFF. Blanket sign-off by V, 2026-12-01, not a per-string read.** The drafts are Claude's; no native speaker reviewed them. The "UNSIGNED" and "not approved" wording below is the drafting note as it was written, and is superseded by this line. The 7 changed `TRIM_SIZES` notes below stay English-only: that is an OPEN question for V, not covered by this sign-off.

The six standard trims KDP publishes no page range for but takes as custom paperback sizes (4.25 × 7, 5 × 7, A5,
7 × 9, 6.63 × 10.25 and 8 × 8 in; KDP help G201834180), V's approval 2026-11-30; `client/index.html` `BEUK:kdpcustom`.
The three keys are new: no existing key's English changed, so no existing translation went stale. They sit in
`client/index.html` `UI_STRINGS`: the `BEUK:kdpcustom strings` block (`KDPCUSTOM_STRINGS`, English and the 12 packs beside
it, right after the `BEUK:customtrim strings` block) and, for Hindi and Marathi, the `BEUK:ui-hi-mr` block, after
`ruler.hint`. **English is Claude's, for V to confirm in the PR. All 14 other languages below are UNSIGNED drafts written
by Claude by hand: not approved, not read by a native speaker.** No translation service or API was called. This section is numbered 20, after main's section 18 (the indent ruler) and section 19 (the EPUBCheck fail line).

What each one is:

- `store.c.trim.okCustomAny`: the store check's Trim size row when a size is not one of the store's standard trims but sits inside its custom-trim range, and that range is the same for every paper (KDP paperback, 4–8.5 × 6–11.69 in). IngramSpark's ranges differ by paper, so its verdict keeps `store.c.trim.okCustom` ("for this paper"). `{trim}` is the trim's label, `{store}` the store's name, `{range}` the range in inches.
- `preflight.kdpCustomNote`: the print preflight's facts line, for a standard trim KDP has no page range for but takes as a custom paperback size (the six above). Before, those six showed `preflight.kdpTrimNote` ("KDP doesn't print this trim — IngramSpark does."), which was no longer true of KDP, and for 7 × 9 in not of IngramSpark's standard list either.
- `preflight.noStoreTrimNote`: the same line for 10 × 8 in, which is in neither store's trim list nor inside either store's custom range (both stop at 8.5 in wide). `preflight.kdpTrimNote` stays, unchanged, for 11 × 8.5 in (IngramSpark lists it, premium colour only).

How the drafts were made:

- Placeholders (`{trim}`, `{store}`, `{range}`) byte for byte, each once.
- `store.c.trim.okCustomAny` is each pack's own `store.c.trim.okCustom` with "for this paper" replaced by "the same for
  every paper", in that pack's words for paper and custom trim.
- The trim word in the two preflight lines is each pack's `preflight.kdpTrimNote` word (corte, format, Format, taglio,
  formaat, формат, kesim, مقاس, 仕上がり, 开本, ट्रिम); "paperback" is each pack's `store.bind.paperback`.

Points worth a look:

- **ja** puts "the same for every paper" inside the brackets with the range (`（{range}、どの用紙でも同じ）`), which
  reads more naturally there than a separate clause.
- **mr** treats ट्रिम as feminine, as its `store.c.trim.okCustom` does.

Changed English-only notes (no key, no translation; for V to decide): the trim grid's note under each trim button is
`TRIM_SIZES[].note` in `client/index.html`, written into the grid as it stands. Trim notes have always been English
only: no note has a string key or a translation in any language, and no commit on this file has ever added
one (`git log -S'"trim.note.'`). This branch changes seven of them, and per the
review's ruling (2026-11-30) they are not translated now. Before → after:

- `4.25x7`: `Mass-market paperback · IngramSpark` → `Mass-market paperback · IngramSpark · KDP paperback as a custom size`
- `5x7`: `Small trade · IngramSpark` → `Small trade · IngramSpark · KDP paperback as a custom size`
- `5.83x8.27`: `A5 — the European trade standard · IngramSpark` → `A5 — the European trade standard · IngramSpark · KDP paperback as a custom size`
- `7x9`: `Workbooks & journals · IngramSpark` → `Workbooks & journals · a custom size at IngramSpark and KDP (paperback)`
- `6.63x10.25`: `Graphic novels & comics · IngramSpark` → `Graphic novels & comics · IngramSpark · KDP paperback as a custom size`
- `8x8`: `Square — children's & photo books · IngramSpark` → `Square — children's & photo books · IngramSpark · KDP paperback as a custom size`
- `10x8`: `Landscape — photo & children's books · IngramSpark` → `Landscape — photo & children's books · not printed by KDP or IngramSpark`

### `store.c.trim.okCustomAny`

- **en** (source, Claude's): {trim} isn't a standard {store} trim, but it sits inside its custom-trim range, the same for every paper ({range}).
- **es** Español: `{trim} no es un corte estándar de {store}, pero está dentro de su rango de corte personalizado, el mismo para todos los papeles ({range}).`
- **fr** Français: `{trim} n’est pas un format standard {store}, mais il entre dans sa plage de formats personnalisés, la même pour tous les papiers ({range}).`
- **de** Deutsch: `{trim} ist kein Standardformat von {store}, liegt aber innerhalb des Bereichs für Sonderformate, der für jedes Papier gleich ist ({range}).`
- **it** Italiano: `{trim} non è un formato standard di {store}, ma rientra nel suo intervallo di formati personalizzati, uguale per ogni carta ({range}).`
- **pt** Português: `{trim} não é um formato padrão da {store}, mas cabe no seu intervalo de formatos personalizados, o mesmo para todos os papéis ({range}).`
- **nl** Nederlands: `{trim} is geen standaardformaat van {store}, maar valt binnen het bereik voor afwijkende formaten, dat voor elk papier hetzelfde is ({range}).`
- **pl** Polski: `{trim} nie jest standardowym formatem {store}, ale mieści się w zakresie formatów niestandardowych, takim samym dla każdego papieru ({range}).`
- **ru** Русский: `{trim} — не стандартный формат {store}, но он входит в диапазон нестандартных форматов, одинаковый для любой бумаги ({range}).`
- **tr** Türkçe: `{trim} standart bir {store} boyutu değil, ama her kâğıt için aynı olan özel kesim aralığının içinde ({range}).`
- **ar** العربية: `{trim} ليس مقاسًا قياسيًا لدى {store}، لكنه يقع ضمن نطاق المقاسات المخصّصة، وهو واحد لكل أنواع الورق ({range}).`
- **hi** हिन्दी: `{trim}, {store} का स्टैंडर्ड ट्रिम नहीं है, पर यह उसकी कस्टम-ट्रिम रेंज ({range}) के अंदर आता है, जो हर कागज़ के लिए एक ही है।`
- **mr** मराठी: `{trim} ही {store} ची प्रमाणित ट्रिम नाही, पण ती त्याच्या कस्टम-ट्रिम मर्यादेत ({range}) बसते, जी प्रत्येक कागदासाठी सारखीच आहे.`
- **ja** 日本語: `{trim} は {store} の標準判型ではありませんが、カスタム判型の範囲（{range}、どの用紙でも同じ）に入っています。`
- **zh-Hans** 简体中文: `{trim} 不是 {store} 的标准开本，但在其自定义开本范围内（{range}，所有纸张相同）。`

### `preflight.kdpCustomNote`

- **en** (source, Claude's): KDP takes this trim as a custom size, for paperbacks only, and publishes no page range for it.
- **es** Español: `KDP acepta este corte como tamaño personalizado, solo en tapa blanda, y no publica un rango de páginas para él.`
- **fr** Français: `KDP accepte ce format comme format personnalisé, en broché uniquement, et ne publie pas de plage de pages pour lui.`
- **de** Deutsch: `KDP nimmt dieses Format als Sonderformat an, nur als Taschenbuch, und nennt dafür keinen Seitenbereich.`
- **it** Italiano: `KDP accetta questo taglio come formato personalizzato, solo in brossura, e non pubblica un intervallo di pagine per esso.`
- **pt** Português: `A KDP aceita este corte como formato personalizado, apenas em brochura, e não publica um intervalo de páginas para ele.`
- **nl** Nederlands: `KDP neemt dit formaat aan als afwijkend formaat, alleen als paperback, en noemt er geen paginabereik voor.`
- **pl** Polski: `KDP przyjmuje ten format jako format niestandardowy, tylko w oprawie miękkiej, i nie podaje dla niego zakresu stron.`
- **ru** Русский: `KDP принимает этот формат как нестандартный, только в мягкой обложке, и не публикует для него диапазон страниц.`
- **tr** Türkçe: `KDP bu kesimi yalnızca karton kapakta özel boyut olarak kabul ediyor ve bunun için bir sayfa aralığı yayımlamıyor.`
- **ar** العربية: `تقبل KDP هذا المقاس مقاسًا مخصّصًا، للغلاف الورقي فقط، ولا تنشر له نطاقًا لعدد الصفحات.`
- **hi** हिन्दी: `KDP यह ट्रिम कस्टम साइज़ के रूप में लेता है, सिर्फ़ पेपरबैक के लिए, और इसके लिए कोई पेज-रेंज नहीं बताता।`
- **mr** मराठी: `KDP ही ट्रिम कस्टम आकार म्हणून घेते, फक्त पेपरबॅकसाठी, आणि तिच्यासाठी पानांची मर्यादा प्रसिद्ध करत नाही.`
- **ja** 日本語: `KDPはこの仕上がりをカスタムサイズとして受け付けます（ペーパーバックのみ）。ページ数の範囲は公開されていません。`
- **zh-Hans** 简体中文: `KDP 将此开本作为自定义尺寸接受，仅限平装，且未公布其页数范围。`

### `preflight.noStoreTrimNote`

- **en** (source, Claude's): Neither KDP nor IngramSpark prints this trim, even as a custom size.
- **es** Español: `Ni KDP ni IngramSpark imprimen este corte, ni siquiera como tamaño personalizado.`
- **fr** Français: `Ni KDP ni IngramSpark n’impriment ce format, même en format personnalisé.`
- **de** Deutsch: `Weder KDP noch IngramSpark druckt dieses Format, auch nicht als Sonderformat.`
- **it** Italiano: `Né KDP né IngramSpark stampano questo taglio, nemmeno come formato personalizzato.`
- **pt** Português: `Nem a KDP nem a IngramSpark imprimem este corte, nem mesmo como formato personalizado.`
- **nl** Nederlands: `KDP noch IngramSpark drukt dit formaat, ook niet als afwijkend formaat.`
- **pl** Polski: `Ani KDP, ani IngramSpark nie drukuje tego formatu, nawet jako formatu niestandardowego.`
- **ru** Русский: `Ни KDP, ни IngramSpark не печатают этот формат, даже как нестандартный.`
- **tr** Türkçe: `Ne KDP ne de IngramSpark bu kesimi basıyor, özel boyut olarak bile.`
- **ar** العربية: `لا تطبع KDP ولا IngramSpark هذا المقاس، ولا حتى مقاسًا مخصّصًا.`
- **hi** हिन्दी: `न KDP यह ट्रिम छापता है, न IngramSpark — कस्टम साइज़ के रूप में भी नहीं।`
- **mr** मराठी: `KDP किंवा IngramSpark दोघेही ही ट्रिम छापत नाहीत — कस्टम आकार म्हणूनही नाही.`
- **ja** 日本語: `KDPもIngramSparkも、この仕上がりはカスタムサイズとしても印刷しません。`
- **zh-Hans** 简体中文: `KDP 和 IngramSpark 都不印这个开本，即使作为自定义尺寸也不印。`

## 21. The print wrap's paper menu: KDP's spine factors (2 new keys, 2 changed numbers, 2026-11-30) — signed off (blanket, 2026-12-01)

> **Status: SIGNED OFF. Blanket sign-off by V, 2026-12-01, not a per-string read.** The drafts are Claude's; no native speaker reviewed them. The "UNSIGNED" and "not approved" wording below is the drafting note as it was written, and is superseded by this line.

The Cover Maker's Print Wrap **Paper stock** menu (`client/index.html` `#cmWrapPaper`, keys `covermk.wrap.paper*` in every
`UI_STRINGS` pack, Hindi and Marathi in `BEUK:ui-hi-mr`). Branch fix/wrap-spine-factors: the menu's factors are now
KDP's published ones (https://kdp.amazon.com/en_US/help/topic/G201953020, fetched 2026-11-30: "White paper: page count
x 0.002252"", "Cream paper: page count x 0.0025"", "Premium Color paper: page count x 0.002347"", "Standard Color
paper: page count x 0.002252""). **English is Claude's, for V to confirm in the PR. All 14 other languages below are
drafts written by Claude by hand: not approved, not read by a native speaker.** No translation service or API was called.

Changed, numbers only (the words are as before, already in the packs): `covermk.wrap.paperWhite` 0.0025 → 0.002252
and `covermk.wrap.paperCream` 0.0027 → 0.0025 in all 15 languages, each written with that pack's own decimal mark.

New: two papers KDP publishes a factor for, which the menu did not offer.

How the drafts were made:

- Each is the pack's own `covermk.wrap.paperWhite` with the paper's name swapped for the colour name the pack already
  uses in Store-ready (`store.ink.std_color`, `store.ink.premium_color`, the part before " · "), and the number
  swapped. Decimal mark, word order and "per page" are the pack's own from `paperWhite`.
- English says "Colour" (the interface's spelling, as `store.ink.*`), not KDP's "Color".

### `covermk.wrap.paperStdColor`

- **en** (source, Claude's): KDP Standard Colour · 0.002252 in per page
- **es** Español: `KDP Color estándar · 0,002252 in por página`
- **fr** Français: `KDP Couleur standard · 0,002252 in par page`
- **de** Deutsch: `KDP Standardfarbe · 0,002252 in pro Seite`
- **it** Italiano: `KDP Colore standard · 0,002252 in per pagina`
- **pt** Português: `KDP Cor padrão · 0,002252 in por página`
- **nl** Nederlands: `KDP Standaardkleur · 0,002252 in per pagina`
- **pl** Polski: `KDP Kolor standardowy · 0,002252 in na stronę`
- **ru** Русский: `KDP Стандартный цвет · 0,002252 in на страницу`
- **tr** Türkçe: `KDP Standart renk · sayfa başına 0,002252 in`
- **ar** العربية: `KDP ألوان قياسية · 0.002252 in للصفحة`
- **hi** हिन्दी: `KDP स्टैंडर्ड रंगीन · हर पेज 0.002252 in`
- **mr** मराठी: `KDP स्टँडर्ड रंगीत · प्रति पान 0.002252 in`
- **ja** 日本語: `KDP スタンダードカラー · 1ページ 0.002252 in`
- **zh-Hans** 简体中文: `KDP 标准彩色 · 每页 0.002252 in`

### `covermk.wrap.paperPremiumColor`

- **en** (source, Claude's): KDP Premium Colour · 0.002347 in per page
- **es** Español: `KDP Color prémium · 0,002347 in por página`
- **fr** Français: `KDP Couleur premium · 0,002347 in par page`
- **de** Deutsch: `KDP Premiumfarbe · 0,002347 in pro Seite`
- **it** Italiano: `KDP Colore premium · 0,002347 in per pagina`
- **pt** Português: `KDP Cor premium · 0,002347 in por página`
- **nl** Nederlands: `KDP Premiumkleur · 0,002347 in per pagina`
- **pl** Polski: `KDP Kolor premium · 0,002347 in na stronę`
- **ru** Русский: `KDP Цвет премиум · 0,002347 in на страницу`
- **tr** Türkçe: `KDP Premium renk · sayfa başına 0,002347 in`
- **ar** العربية: `KDP ألوان ممتازة · 0.002347 in للصفحة`
- **hi** हिन्दी: `KDP प्रीमियम रंगीन · हर पेज 0.002347 in`
- **mr** मराठी: `KDP प्रीमियम रंगीत · प्रति पान 0.002347 in`
- **ja** 日本語: `KDP プレミアムカラー · 1ページ 0.002347 in`
- **zh-Hans** 简体中文: `KDP 高级彩色 · 每页 0.002347 in`

## 22. Bringing a book to the desk: one at a time, its progress and its Cancel (16 keys, 2026-11-30) — signed off (blanket, 2026-12-01)

> **Status: SIGNED OFF. Blanket sign-off by V, 2026-12-01, not a per-string read.** The drafts are Claude's; no native speaker reviewed them. The "UNSIGNED" and "not approved" wording below is the drafting note as it was written, and is superseded by this line.

The overlay that greys the page while a book is brought to the desk (`studio/src/book/deskJob.ts` and `DeskBusy.tsx`:
a shelf book, a backup opened, a History restore, the sample, a new book, a book reopened from this device). Its 16 keys
sit in `client/index.html` `UI_STRINGS`: the `BEUK:deskbusy strings` block (`DESKBUSY_STRINGS`, English and the 12 packs
beside it, right after the `BEUK:importbusy strings` block) and, for Hindi and Marathi, the `BEUK:ui-hi-mr` block, after
`impbusy.save`. **UNSIGNED. English is Claude's, for V to confirm in the PR. All 14 other languages below are drafts
written by Claude by hand: not approved, not read by a native speaker.** No translation service or API was called.
Numbered 22: sections 14 to 18 were taken, and main's sections 19 (the EPUBCheck line), 20 (KDP's custom paperback trims) and 21 (the print wrap's paper menu) merged first.

- `deskbusy.pictures`, `deskbusy.chapters` and `deskbusy.save` carry `{done}` and `{total}` (counted of the whole), not
  `{n}`: 1.0's rule picks a `Plural` twin for an `{n}` call, and these lines have no plural to choose. Hindi and Marathi
  put the total first, as `impbusy.pages` does.
- `deskbusy.cancel` repeats each language's "Cancel" (`impbusy.cancel`): Turkish keeps `Vazgeç`, and `deskbusy.cancelled`
  follows it there (`Vazgeçildi`).
- `deskbusy.moveNote` is shown only while a book an older build kept moves to model v3 (the one-time move, `migrate.ts`).
- `deskbusy.wait` is said only when something asks for a second book while one is on its way (the overlay takes every
  click, so it is a toast for the paths that are not clicks).

### `deskbusy.title`

- **en** (source, Claude's): Bringing a book to your desk
- **es** Español: `Llevando un libro a tu escritorio`
- **fr** Français: `Votre livre arrive sur le bureau`
- **de** Deutsch: `Ein Buch kommt auf Ihren Schreibtisch`
- **it** Italiano: `Un libro sta arrivando sulla tua scrivania`
- **pt** Português: `A trazer um livro para a sua secretária`
- **nl** Nederlands: `Een boek komt naar uw bureau`
- **pl** Polski: `Książka trafia na Twoje biurko`
- **ru** Русский: `Книга переносится на ваш стол`
- **tr** Türkçe: `Bir kitap masanıza geliyor`
- **ar** العربية: `جارٍ إحضار كتاب إلى مكتبك`
- **hi** हिन्दी: `किताब आपकी मेज़ पर लाई जा रही है`
- **mr** मराठी: `पुस्तक तुमच्या टेबलावर आणले जात आहे`
- **ja** 日本語: `本を机に運んでいます`
- **zh-Hans** 简体中文: `正在把书拿到你的书桌上`

### `deskbusy.bar`

- **en** (source, Claude's): Progress of bringing the book to your desk
- **es** Español: `Progreso de llevar el libro a tu escritorio`
- **fr** Français: `Progression de l’arrivée du livre sur le bureau`
- **de** Deutsch: `Fortschritt: das Buch kommt auf den Schreibtisch`
- **it** Italiano: `Avanzamento dell’arrivo del libro sulla scrivania`
- **pt** Português: `Progresso da chegada do livro à secretária`
- **nl** Nederlands: `Voortgang van het boek naar het bureau`
- **pl** Polski: `Postęp przenoszenia książki na biurko`
- **ru** Русский: `Ход переноса книги на стол`
- **tr** Türkçe: `Kitabın masanıza gelme ilerlemesi`
- **ar** العربية: `تقدّم إحضار الكتاب إلى مكتبك`
- **hi** हिन्दी: `किताब को मेज़ पर लाने की प्रगति`
- **mr** मराठी: `पुस्तक टेबलावर आणण्याची प्रगती`
- **ja** 日本語: `本を机に運ぶ進行状況`
- **zh-Hans** 简体中文: `把书拿到书桌上的进度`

### `deskbusy.cancel`

- **en** (source, Claude's): Cancel
- **es** Español: `Cancelar`
- **fr** Français: `Annuler`
- **de** Deutsch: `Abbrechen`
- **it** Italiano: `Annulla`
- **pt** Português: `Cancelar`
- **nl** Nederlands: `Annuleren`
- **pl** Polski: `Anuluj`
- **ru** Русский: `Отмена`
- **tr** Türkçe: `Vazgeç`
- **ar** العربية: `إلغاء`
- **hi** हिन्दी: `रद्द करें`
- **mr** मराठी: `रद्द करा`
- **ja** 日本語: `キャンセル`
- **zh-Hans** 简体中文: `取消`

### `deskbusy.noCancel`

- **en** (source, Claude's): This step writes the book on this device, so it cannot be stopped part-way.
- **es** Español: `Este paso escribe el libro en este dispositivo, así que no se puede detener a medias.`
- **fr** Français: `Cette étape écrit le livre sur cet appareil : elle ne peut pas être interrompue en cours de route.`
- **de** Deutsch: `Dieser Schritt schreibt das Buch auf diesem Gerät und kann daher nicht mittendrin angehalten werden.`
- **it** Italiano: `Questo passaggio scrive il libro su questo dispositivo, quindi non si può fermare a metà.`
- **pt** Português: `Este passo escreve o livro neste dispositivo, por isso não pode ser interrompido a meio.`
- **nl** Nederlands: `Deze stap schrijft het boek op dit apparaat en kan daarom niet halverwege worden gestopt.`
- **pl** Polski: `Ten krok zapisuje książkę na tym urządzeniu, więc nie można go przerwać w połowie.`
- **ru** Русский: `На этом шаге книга записывается на это устройство, поэтому его нельзя прервать на полпути.`
- **tr** Türkçe: `Bu adım kitabı bu cihaza yazıyor; bu yüzden yarıda durdurulamaz.`
- **ar** العربية: `هذه الخطوة تكتب الكتاب على هذا الجهاز، لذا لا يمكن إيقافها في منتصفها.`
- **hi** हिन्दी: `यह चरण किताब को इस डिवाइस पर लिख रहा है, इसलिए इसे बीच में रोका नहीं जा सकता।`
- **mr** मराठी: `या टप्प्यात पुस्तक या डिव्हाइसवर लिहिले जात आहे, म्हणून तो मध्येच थांबवता येत नाही.`
- **ja** 日本語: `この手順ではこのデバイスに本を書き込んでいるため、途中で止めることはできません。`
- **zh-Hans** 简体中文: `这一步正在把书写入此设备，因此不能中途停止。`

### `deskbusy.moveNote`

- **en** (source, Claude's): Beuk keeps books a new way now. This book moves once, and the move cannot be stopped part-way, so the book is never left half-moved.
- **es** Español: `Beuk guarda ahora los libros de otra manera. Este libro se traslada una sola vez y el traslado no se puede detener a medias, así que el libro nunca queda a medio trasladar.`
- **fr** Français: `Beuk conserve désormais les livres autrement. Ce livre est déplacé une seule fois, et ce déplacement ne peut pas être interrompu : le livre n’est jamais laissé à moitié déplacé.`
- **de** Deutsch: `Beuk bewahrt Bücher jetzt auf eine neue Art auf. Dieses Buch wird einmal umgezogen, und der Umzug kann nicht mittendrin angehalten werden, damit das Buch nie halb umgezogen bleibt.`
- **it** Italiano: `Beuk ora conserva i libri in un modo nuovo. Questo libro viene spostato una sola volta e lo spostamento non si può fermare a metà, così il libro non resta mai spostato a metà.`
- **pt** Português: `O Beuk guarda agora os livros de uma nova maneira. Este livro muda uma única vez, e a mudança não pode ser interrompida a meio, para que o livro nunca fique meio mudado.`
- **nl** Nederlands: `Beuk bewaart boeken nu op een nieuwe manier. Dit boek verhuist één keer, en die verhuizing kan niet halverwege worden gestopt, zodat het boek nooit half verhuisd blijft.`
- **pl** Polski: `Beuk przechowuje teraz książki w nowy sposób. Ta książka zostaje przeniesiona raz i przenosin nie można przerwać w połowie, więc książka nigdy nie zostaje przeniesiona tylko częściowo.`
- **ru** Русский: `Теперь Beuk хранит книги по-новому. Эта книга переезжает один раз, и переезд нельзя прервать на полпути, поэтому книга никогда не остаётся перенесённой наполовину.`
- **tr** Türkçe: `Beuk artık kitapları yeni bir şekilde saklıyor. Bu kitap bir kez taşınır ve taşıma yarıda durdurulamaz; böylece kitap hiçbir zaman yarı taşınmış kalmaz.`
- **ar** العربية: `يحفظ Beuk الكتب الآن بطريقة جديدة. يُنقل هذا الكتاب مرة واحدة، ولا يمكن إيقاف النقل في منتصفه، فلا يبقى الكتاب منقولًا إلى نصفه أبدًا.`
- **hi** हिन्दी: `Beuk अब किताबें नए तरीके से रखता है। यह किताब एक बार ही नए तरीके में जाती है, और यह बदलाव बीच में रोका नहीं जा सकता, ताकि किताब कभी आधी-अधूरी न रहे।`
- **mr** मराठी: `Beuk आता पुस्तके नव्या पद्धतीने ठेवते. हे पुस्तक एकदाच नव्या पद्धतीत जाते, आणि हा बदल मध्येच थांबवता येत नाही, त्यामुळे पुस्तक कधीही अर्धवट राहत नाही.`
- **ja** 日本語: `Beuk は本を新しい方法で保管するようになりました。この本の移行は一度だけで、途中で止めることはできません。そのため本が中途半端に移行された状態になることはありません。`
- **zh-Hans** 简体中文: `Beuk 现在用新的方式保存书。这本书只迁移一次，而且迁移不能中途停止，所以书绝不会只迁移一半。`

### `deskbusy.cancelled`

- **en** (source, Claude's): Cancelled. The book on your desk is just as it was.
- **es** Español: `Cancelado. El libro de tu escritorio está tal como estaba.`
- **fr** Français: `Annulé. Le livre de votre bureau est tel qu’il était.`
- **de** Deutsch: `Abgebrochen. Das Buch auf Ihrem Schreibtisch ist so, wie es war.`
- **it** Italiano: `Annullato. Il libro sulla tua scrivania è com’era.`
- **pt** Português: `Cancelado. O livro da sua secretária está tal como estava.`
- **nl** Nederlands: `Geannuleerd. Het boek op uw bureau is zoals het was.`
- **pl** Polski: `Anulowano. Książka na Twoim biurku jest taka jak przedtem.`
- **ru** Русский: `Отменено. Книга на вашем столе осталась такой, какой была.`
- **tr** Türkçe: `Vazgeçildi. Masanızdaki kitap olduğu gibi duruyor.`
- **ar** العربية: `أُلغي. الكتاب الذي على مكتبك كما كان تمامًا.`
- **hi** हिन्दी: `रद्द हुआ। आपकी मेज़ पर रखी किताब वैसी ही है जैसी थी।`
- **mr** मराठी: `रद्द केले. तुमच्या टेबलावरचे पुस्तक जसे होते तसेच आहे.`
- **ja** 日本語: `キャンセルしました。机の上の本は元のままです。`
- **zh-Hans** 简体中文: `已取消。你书桌上的书保持原样。`

### `deskbusy.wait`

- **en** (source, Claude's): A book is on its way to your desk. Try again when it has arrived.
- **es** Español: `Ya va un libro de camino a tu escritorio. Vuelve a intentarlo cuando haya llegado.`
- **fr** Français: `Un livre est déjà en route vers votre bureau. Réessayez quand il sera arrivé.`
- **de** Deutsch: `Ein Buch ist schon auf dem Weg zu Ihrem Schreibtisch. Versuchen Sie es noch einmal, wenn es angekommen ist.`
- **it** Italiano: `Un libro sta già arrivando sulla tua scrivania. Riprova quando sarà arrivato.`
- **pt** Português: `Já vem um livro a caminho da sua secretária. Tente de novo quando tiver chegado.`
- **nl** Nederlands: `Er is al een boek onderweg naar uw bureau. Probeer het opnieuw als het er is.`
- **pl** Polski: `Jedna książka jest już w drodze na Twoje biurko. Spróbuj ponownie, gdy dotrze.`
- **ru** Русский: `Одна книга уже на пути к вашему столу. Попробуйте снова, когда она прибудет.`
- **tr** Türkçe: `Bir kitap zaten masanıza doğru yolda. Geldiğinde yeniden deneyin.`
- **ar** العربية: `هناك كتاب في طريقه إلى مكتبك. حاول مرة أخرى عندما يصل.`
- **hi** हिन्दी: `एक किताब पहले से आपकी मेज़ की ओर आ रही है। उसके पहुँचने के बाद फिर कोशिश करें।`
- **mr** मराठी: `एक पुस्तक आधीच तुमच्या टेबलाकडे येत आहे. ते पोहोचल्यावर पुन्हा प्रयत्न करा.`
- **ja** 日本語: `別の本がすでに机に向かっています。届いてからもう一度お試しください。`
- **zh-Hans** 简体中文: `已有一本书正在送往你的书桌。等它到了再试一次。`

### `deskbusy.fetch`

- **en** (source, Claude's): Fetching the book from your shelf…
- **es** Español: `Trayendo el libro de tu estantería…`
- **fr** Français: `Récupération du livre sur votre étagère…`
- **de** Deutsch: `Das Buch wird aus Ihrem Regal geholt…`
- **it** Italiano: `Recupero del libro dal tuo scaffale…`
- **pt** Português: `A buscar o livro à sua estante…`
- **nl** Nederlands: `Het boek wordt van uw boekenplank gehaald…`
- **pl** Polski: `Pobieranie książki z Twojej półki…`
- **ru** Русский: `Берём книгу с вашей полки…`
- **tr** Türkçe: `Kitap rafınızdan alınıyor…`
- **ar** العربية: `جارٍ جلب الكتاب من رفّك…`
- **hi** हिन्दी: `किताब आपकी शेल्फ़ से लाई जा रही है…`
- **mr** मराठी: `पुस्तक तुमच्या शेल्फवरून आणत आहे…`
- **ja** 日本語: `本棚から本を取り出しています…`
- **zh-Hans** 简体中文: `正在从你的书架取书…`

### `deskbusy.pictures`

- **en** (source, Claude's): Fetching its pictures: {done} of {total}…
- **es** Español: `Trayendo sus imágenes: {done} de {total}…`
- **fr** Français: `Récupération de ses images : {done} sur {total}…`
- **de** Deutsch: `Seine Bilder werden geholt: {done} von {total}…`
- **it** Italiano: `Recupero delle sue immagini: {done} di {total}…`
- **pt** Português: `A buscar as imagens: {done} de {total}…`
- **nl** Nederlands: `De afbeeldingen worden gehaald: {done} van {total}…`
- **pl** Polski: `Pobieranie jej obrazów: {done} z {total}…`
- **ru** Русский: `Загружаем её изображения: {done} из {total}…`
- **tr** Türkçe: `Resimleri alınıyor: {done} / {total}…`
- **ar** العربية: `جارٍ جلب صوره: {done} من {total}…`
- **hi** हिन्दी: `उसकी तस्वीरें लाई जा रही हैं: {total} में से {done}…`
- **mr** मराठी: `त्याची चित्रे आणत आहे: {total} पैकी {done}…`
- **ja** 日本語: `画像を取得しています：{done} / {total}…`
- **zh-Hans** 简体中文: `正在获取书中的图片：{done} / {total}…`

### `deskbusy.device`

- **en** (source, Claude's): Opening the copy on this device…
- **es** Español: `Abriendo la copia de este dispositivo…`
- **fr** Français: `Ouverture de la copie de cet appareil…`
- **de** Deutsch: `Die Kopie auf diesem Gerät wird geöffnet…`
- **it** Italiano: `Apertura della copia su questo dispositivo…`
- **pt** Português: `A abrir a cópia deste dispositivo…`
- **nl** Nederlands: `De kopie op dit apparaat wordt geopend…`
- **pl** Polski: `Otwieranie kopii na tym urządzeniu…`
- **ru** Русский: `Открываем копию на этом устройстве…`
- **tr** Türkçe: `Bu cihazdaki kopya açılıyor…`
- **ar** العربية: `جارٍ فتح النسخة التي على هذا الجهاز…`
- **hi** हिन्दी: `इस डिवाइस पर रखी कॉपी खोली जा रही है…`
- **mr** मराठी: `या डिव्हाइसवरची प्रत उघडत आहे…`
- **ja** 日本語: `このデバイスのコピーを開いています…`
- **zh-Hans** 简体中文: `正在打开此设备上的副本…`

### `deskbusy.move`

- **en** (source, Claude's): Moving it to the new way of keeping books…
- **es** Español: `Pasándolo a la nueva manera de guardar los libros…`
- **fr** Français: `Passage à la nouvelle façon de conserver les livres…`
- **de** Deutsch: `Es zieht auf die neue Art der Aufbewahrung um…`
- **it** Italiano: `Passaggio al nuovo modo di conservare i libri…`
- **pt** Português: `A passá-lo para a nova maneira de guardar livros…`
- **nl** Nederlands: `Het verhuist naar de nieuwe manier van bewaren…`
- **pl** Polski: `Przenoszenie do nowego sposobu przechowywania książek…`
- **ru** Русский: `Переносим её в новый способ хранения книг…`
- **tr** Türkçe: `Kitapları saklamanın yeni yoluna taşınıyor…`
- **ar** العربية: `جارٍ نقله إلى الطريقة الجديدة لحفظ الكتب…`
- **hi** हिन्दी: `इसे किताबें रखने के नए तरीके में ले जाया जा रहा है…`
- **mr** मराठी: `पुस्तके ठेवण्याच्या नव्या पद्धतीत नेत आहे…`
- **ja** 日本語: `新しい保管方法に移しています…`
- **zh-Hans** 简体中文: `正在迁移到新的保存方式…`

### `deskbusy.chapters`

- **en** (source, Claude's): Loading the chapters: {done} of {total}…
- **es** Español: `Cargando los capítulos: {done} de {total}…`
- **fr** Français: `Chargement des chapitres : {done} sur {total}…`
- **de** Deutsch: `Die Kapitel werden geladen: {done} von {total}…`
- **it** Italiano: `Caricamento dei capitoli: {done} di {total}…`
- **pt** Português: `A carregar os capítulos: {done} de {total}…`
- **nl** Nederlands: `De hoofdstukken worden geladen: {done} van {total}…`
- **pl** Polski: `Wczytywanie rozdziałów: {done} z {total}…`
- **ru** Русский: `Загружаем главы: {done} из {total}…`
- **tr** Türkçe: `Bölümler yükleniyor: {done} / {total}…`
- **ar** العربية: `جارٍ تحميل الفصول: {done} من {total}…`
- **hi** हिन्दी: `अध्याय लोड हो रहे हैं: {total} में से {done}…`
- **mr** मराठी: `प्रकरणे लोड होत आहेत: {total} पैकी {done}…`
- **ja** 日本語: `章を読み込んでいます：{done} / {total}…`
- **zh-Hans** 简体中文: `正在加载章节：{done} / {total}…`

### `deskbusy.read`

- **en** (source, Claude's): Reading the book…
- **es** Español: `Leyendo el libro…`
- **fr** Français: `Lecture du livre…`
- **de** Deutsch: `Das Buch wird gelesen…`
- **it** Italiano: `Lettura del libro…`
- **pt** Português: `A ler o livro…`
- **nl** Nederlands: `Het boek wordt gelezen…`
- **pl** Polski: `Czytanie książki…`
- **ru** Русский: `Читаем книгу…`
- **tr** Türkçe: `Kitap okunuyor…`
- **ar** العربية: `جارٍ قراءة الكتاب…`
- **hi** हिन्दी: `किताब पढ़ी जा रही है…`
- **mr** मराठी: `पुस्तक वाचत आहे…`
- **ja** 日本語: `本を読んでいます…`
- **zh-Hans** 简体中文: `正在读取书…`

### `deskbusy.save`

- **en** (source, Claude's): Saving the chapters on this device: {done} of {total}…
- **es** Español: `Guardando los capítulos en este dispositivo: {done} de {total}…`
- **fr** Français: `Enregistrement des chapitres sur cet appareil : {done} sur {total}…`
- **de** Deutsch: `Die Kapitel werden auf diesem Gerät gespeichert: {done} von {total}…`
- **it** Italiano: `Salvataggio dei capitoli su questo dispositivo: {done} di {total}…`
- **pt** Português: `A guardar os capítulos neste dispositivo: {done} de {total}…`
- **nl** Nederlands: `De hoofdstukken worden op dit apparaat opgeslagen: {done} van {total}…`
- **pl** Polski: `Zapisywanie rozdziałów na tym urządzeniu: {done} z {total}…`
- **ru** Русский: `Сохраняем главы на этом устройстве: {done} из {total}…`
- **tr** Türkçe: `Bölümler bu cihaza kaydediliyor: {done} / {total}…`
- **ar** العربية: `جارٍ حفظ الفصول على هذا الجهاز: {done} من {total}…`
- **hi** हिन्दी: `अध्याय इस डिवाइस पर सेव हो रहे हैं: {total} में से {done}…`
- **mr** मराठी: `प्रकरणे या डिव्हाइसवर सेव्ह होत आहेत: {total} पैकी {done}…`
- **ja** 日本語: `章をこのデバイスに保存しています：{done} / {total}…`
- **zh-Hans** 简体中文: `正在把章节保存到此设备：{done} / {total}…`

### `deskbusy.saveAll`

- **en** (source, Claude's): Saving the book on this device…
- **es** Español: `Guardando el libro en este dispositivo…`
- **fr** Français: `Enregistrement du livre sur cet appareil…`
- **de** Deutsch: `Das Buch wird auf diesem Gerät gespeichert…`
- **it** Italiano: `Salvataggio del libro su questo dispositivo…`
- **pt** Português: `A guardar o livro neste dispositivo…`
- **nl** Nederlands: `Het boek wordt op dit apparaat opgeslagen…`
- **pl** Polski: `Zapisywanie książki na tym urządzeniu…`
- **ru** Русский: `Сохраняем книгу на этом устройстве…`
- **tr** Türkçe: `Kitap bu cihaza kaydediliyor…`
- **ar** العربية: `جارٍ حفظ الكتاب على هذا الجهاز…`
- **hi** हिन्दी: `किताब इस डिवाइस पर सेव हो रही है…`
- **mr** मराठी: `पुस्तक या डिव्हाइसवर सेव्ह होत आहे…`
- **ja** 日本語: `本をこのデバイスに保存しています…`
- **zh-Hans** 简体中文: `正在把书保存到此设备…`

### `deskbusy.draw`

- **en** (source, Claude's): Drawing the page…
- **es** Español: `Dibujando la página…`
- **fr** Français: `Affichage de la page…`
- **de** Deutsch: `Die Seite wird gezeichnet…`
- **it** Italiano: `Disegno della pagina…`
- **pt** Português: `A desenhar a página…`
- **nl** Nederlands: `De pagina wordt getekend…`
- **pl** Polski: `Rysowanie strony…`
- **ru** Русский: `Рисуем страницу…`
- **tr** Türkçe: `Sayfa çiziliyor…`
- **ar** العربية: `جارٍ رسم الصفحة…`
- **hi** हिन्दी: `पेज बनाया जा रहा है…`
- **mr** मराठी: `पान तयार होत आहे…`
- **ja** 日本語: `ページを描いています…`
- **zh-Hans** 简体中文: `正在绘制页面…`

## 23. Store-ready? for eBooks: Amazon KDP (192 keys, 2026-11-30) — signed off (blanket, 2026-12-01)

> **Status: SIGNED OFF. Blanket sign-off by V, 2026-12-01, not a per-string read.** The drafts are Claude's; no native speaker reviewed them. The "UNSIGNED" and "not approved" wording below is the drafting note as it was written, and is superseded by this line.

Store publishing checks, slice 1 (`client/index.html` `BEUK:ebookcheck`): the Print / eBook switch at the top of the
Store-ready? dialog, the KDP eBook verdict, the severity words, every check's name and findings, the Kindle Previewer
attestation and the "Before you upload" lines. The keys sit in `client/index.html` `UI_STRINGS`: the
`BEUK:ebookcheck strings` block (`EBOOKCHECK_STRINGS`, English and the 12 packs beside it, right after the
`BEUK:importbusy strings` block) and, for Hindi and Marathi, the `BEUK:ui-hi-mr` block, after `ruler.hint`.
**English is Claude's, for V to confirm in the PR. All 14 other languages below are drafts written by Claude by hand:
not approved, not read by a native speaker.** No translation service or API was called. The section number may change
when another branch's section merges first.

What is NOT here, on purpose: the stores' own sentences. Each line of the report quotes KDP's or the Kindle Publishing
Guidelines' words as written, in English, marked `lang="en"`, from `EBOOK_RULES` (a translation would put words in the
store's mouth). Only Beuk's own words around them are translated.

What the keys are:

- `store.mode.*`: the Print / eBook switch (`lbl` is its group's visible label).
- `store.st.na`: the status chip of a line that does not apply (beside 1.0's Pass / Fail / Warning / Not checked).
- `store.ebk.sub`: the line under the switch in eBook mode.
- `store.ebk.v.*`: the four verdicts (`{store}` is "Amazon KDP") and the line under each.
- `store.ebk.facts`: the facts line under the verdict (`{file}` is the KDP file's name, `{date}` the day).
- `store.ebk.sev.*`: the severity words, V's §3 wording: will block your upload / may get a warning or quality notice /
  recommended / not stated by the store.
- `store.ebk.lookH`, `passedH`, `tellH`, `tellSub`: the report's three headings and the line under "Before you upload".
  `{k}` is a count; each draft words it with the count after a colon so one form fits every number.
- `store.ebk.source`: the link under each quote (`{src}` is the page's title, in English, and the section).
- `store.ebk.note.*`: the note on a line shown as a warning while a question is open (a CONFIRM rule; Beuk's own
  stylesheet before V's upload test; the hidden landmarks list; position for the chapter backdrop).
- `store.ebk.fix.*`, `store.ebk.act.settings`: remedies and one button.
- `store.ebk.fld.*`: a field's name inside `matchOpf`, `matchTitlePage` and `coverTextField` (lower case in the
  languages that put it mid-sentence).
- `store.ebk.n.previewer`, `f.kpNc`, `f.kpOk`, `f.kpStale`, `kpAttest`, `kpUndo`: the Kindle Previewer line and its tick.
- `store.ebk.n.*`: each check's name. `store.ebk.f.*`: what a check found. `{list}` is a list of section names, file
  names or CSS (left as written); `{k}` and `{n2}` are counts; `{w}`, `{h}`, `{s}`, `{min}`, `{max}` numbers;
  `{size}`, `{help}`, `{kpg}` sizes in MB.
- `store.ebk.why.*`: the kinds of stray character, and two picture problems inside `foundIn`'s list.
- `store.ebk.tell.*`: the "Before you upload" lines, each above KDP's own words.

How the drafts were made:

- Placeholders byte for byte, each as often as in English (the generator refuses a draft that changes them).
- Status and store words follow each pack's own Store-ready? strings: `store.st.*` for Pass / Fail / Warning / Not
  checked, `store.verdict.ready` for "Ready for", `store.act.cover`, `store.fixLabel`; each language's address form as
  those strings use it (*tú* in Spanish, *vous* in French, *du* in German as the German store strings have it, *tu* in
  Italian, *je* in Dutch; pt follows the pt-PT words its pack uses).
- Kindle Previewer, KDP, EPUB, NCX, CSS property names and values (`display: none`, `position`) stay as written.

Points worth a look:

- **de** uses *du*, as the German Store-ready? strings do; the custom-trim drafts (section 17) use *Sie*.
- **ar** keeps "EPUB" and the CSS words in Latin script inside the Arabic sentence.
- **ja** and **zh-Hans** render "(eBook)" as （電子書籍）/（电子书） with full-width brackets, as their verdict lines
  elsewhere do.
- **pl** and **ru** put counts after a colon ("plików stron (HTML): {k}") so one form fits every number.
- `store.ebk.f.picLow` and `picLowMaybe` are long: they carry the arithmetic Beuk uses (KDP's full page at 300 ppi is
  1200 × 1800 px), so the writer can check it.

### `store.mode.lbl`

- **en** (source, Claude's): Check for
- **es** Español: `Comprobar para`
- **fr** Français: `Vérifier pour`
- **de** Deutsch: `Prüfen für`
- **it** Italiano: `Verifica per`
- **pt** Português: `Verificar para`
- **nl** Nederlands: `Controleren voor`
- **pl** Polski: `Sprawdź dla`
- **ru** Русский: `Проверить для`
- **tr** Türkçe: `Şunun için denetle`
- **ar** العربية: `افحص من أجل`
- **hi** हिन्दी: `किसके लिए जाँचें`
- **mr** मराठी: `कशासाठी तपासायचे`
- **ja** 日本語: `確認する対象`
- **zh-Hans** 简体中文: `检查对象`

### `store.mode.print`

- **en** (source, Claude's): Print
- **es** Español: `Impresión`
- **fr** Français: `Impression`
- **de** Deutsch: `Druck`
- **it** Italiano: `Stampa`
- **pt** Português: `Impressão`
- **nl** Nederlands: `Druk`
- **pl** Polski: `Druk`
- **ru** Русский: `Печать`
- **tr** Türkçe: `Baskı`
- **ar** العربية: `الطباعة`
- **hi** हिन्दी: `प्रिंट`
- **mr** मराठी: `प्रिंट`
- **ja** 日本語: `印刷`
- **zh-Hans** 简体中文: `印刷`

### `store.mode.ebook`

- **en** (source, Claude's): eBook
- **es** Español: `Libro electrónico`
- **fr** Français: `Livre numérique`
- **de** Deutsch: `E-Book`
- **it** Italiano: `eBook`
- **pt** Português: `Livro eletrónico`
- **nl** Nederlands: `E-book`
- **pl** Polski: `E-book`
- **ru** Русский: `Электронная книга`
- **tr** Türkçe: `E-kitap`
- **ar** العربية: `الكتاب الإلكتروني`
- **hi** हिन्दी: `ई-बुक`
- **mr** मराठी: `ई-बुक`
- **ja** 日本語: `電子書籍`
- **zh-Hans** 简体中文: `电子书`

### `store.st.na`

- **en** (source, Claude's): Does not apply
- **es** Español: `No aplica`
- **fr** Français: `Sans objet`
- **de** Deutsch: `Entfällt`
- **it** Italiano: `Non si applica`
- **pt** Português: `Não se aplica`
- **nl** Nederlands: `Niet van toepassing`
- **pl** Polski: `Nie dotyczy`
- **ru** Русский: `Не относится`
- **tr** Türkçe: `Geçerli değil`
- **ar** العربية: `لا ينطبق`
- **hi** हिन्दी: `लागू नहीं`
- **mr** मराठी: `लागू नाही`
- **ja** 日本語: `対象外`
- **zh-Hans** 简体中文: `不适用`

### `store.ebk.sub`

- **en** (source, Claude's): Checks the eBook file Beuk builds for each store against that store's published rules. Each line quotes the store's own words and links to them; anything Beuk can't check says so, and why.
- **es** Español: `Comprueba el archivo de libro electrónico que Beuk prepara para cada tienda con las reglas publicadas de esa tienda. Cada línea cita las palabras de la propia tienda y enlaza a ellas; lo que Beuk no puede comprobar lo dice, y por qué.`
- **fr** Français: `Vérifie le fichier de livre numérique que Beuk prépare pour chaque boutique d’après les règles publiées par cette boutique. Chaque ligne cite les mots de la boutique et renvoie vers eux ; ce que Beuk ne peut pas vérifier, il le dit, et pourquoi.`
- **de** Deutsch: `Prüft die E-Book-Datei, die Beuk für jeden Shop erstellt, an den veröffentlichten Regeln dieses Shops. Jede Zeile zitiert den Shop im Wortlaut und verlinkt die Quelle; was Beuk nicht prüfen kann, sagt es, und warum.`
- **it** Italiano: `Verifica il file eBook che Beuk prepara per ogni store secondo le regole pubblicate da quello store. Ogni riga cita le parole dello store e rimanda alla fonte; ciò che Beuk non può verificare lo dice, e spiega perché.`
- **pt** Português: `Verifica o ficheiro de livro eletrónico que o Beuk prepara para cada loja segundo as regras publicadas dessa loja. Cada linha cita as palavras da própria loja e liga para elas; o que o Beuk não consegue verificar, di-lo, e porquê.`
- **nl** Nederlands: `Controleert het e-bookbestand dat Beuk voor elke winkel maakt aan de gepubliceerde regels van die winkel. Elke regel citeert de winkel letterlijk en linkt naar de bron; wat Beuk niet kan controleren, zegt het, en waarom.`
- **pl** Polski: `Sprawdza plik e-booka, który Beuk przygotowuje dla każdego sklepu, według opublikowanych zasad tego sklepu. Każdy wiersz cytuje słowa sklepu i podaje do nich link; czego Beuk nie może sprawdzić, mówi o tym i wyjaśnia dlaczego.`
- **ru** Русский: `Проверяет файл электронной книги, который Beuk готовит для каждого магазина, по опубликованным правилам этого магазина. Каждая строка цитирует слова самого магазина и даёт ссылку на них; если Beuk не может что-то проверить, он так и говорит и объясняет почему.`
- **tr** Türkçe: `Beuk'un her mağaza için hazırladığı e-kitap dosyasını o mağazanın yayımlanmış kurallarına göre denetler. Her satır mağazanın kendi sözlerini aktarır ve kaynağa bağlantı verir; Beuk'un denetleyemediği şeyler bunu ve nedenini söyler.`
- **ar** العربية: `يفحص ملف الكتاب الإلكتروني الذي يُعدّه Beuk لكل متجر وفق القواعد المنشورة لذلك المتجر. كل سطر يقتبس كلمات المتجر نفسه ويربط إليها؛ وما لا يستطيع Beuk فحصه يقول ذلك ويذكر السبب.`
- **hi** हिन्दी: `Beuk हर स्टोर के लिए जो ई-बुक फ़ाइल बनाता है, उसे उस स्टोर के छपे नियमों से जाँचता है। हर पंक्ति स्टोर के अपने शब्द उद्धृत करती है और उनका लिंक देती है; जो Beuk नहीं जाँच सकता, वह यह बताता है, और क्यों।`
- **mr** मराठी: `Beuk प्रत्येक स्टोअरसाठी जी ई-बुक फाइल बनवतो, ती त्या स्टोअरच्या प्रकाशित नियमांनुसार तपासतो. प्रत्येक ओळ स्टोअरचेच शब्द उद्धृत करते आणि त्यांची लिंक देते; जे Beuk तपासू शकत नाही, ते तसे सांगते, आणि का तेही.`
- **ja** 日本語: `Beuk が各ストア向けに作る電子書籍ファイルを、そのストアが公開しているルールで確認します。各行はストア自身の文言を引用し、出典にリンクします。Beuk が確認できないものは、そのことと理由を示します。`
- **zh-Hans** 简体中文: `按照各商店公布的规则，检查 Beuk 为该商店生成的电子书文件。每一行都引用商店自己的原话并附上链接；Beuk 无法检查的内容会说明情况和原因。`

### `store.ebk.v.ready`

- **en** (source, Claude's): Ready for {store} (eBook)
- **es** Español: `Listo para {store} (libro electrónico)`
- **fr** Français: `Prêt pour {store} (livre numérique)`
- **de** Deutsch: `Bereit für {store} (E-Book)`
- **it** Italiano: `Pronto per {store} (eBook)`
- **pt** Português: `Pronto para a {store} (livro eletrónico)`
- **nl** Nederlands: `Klaar voor {store} (e-book)`
- **pl** Polski: `Gotowe dla {store} (e-book)`
- **ru** Русский: `Готово для {store} (электронная книга)`
- **tr** Türkçe: `{store} için hazır (e-kitap)`
- **ar** العربية: `جاهز لـ {store} (كتاب إلكتروني)`
- **hi** हिन्दी: `{store} के लिए तैयार (ई-बुक)`
- **mr** मराठी: `{store} साठी तयार (ई-बुक)`
- **ja** 日本語: `{store} に入稿できます（電子書籍）`
- **zh-Hans** 简体中文: `可以上架 {store}（电子书）`

### `store.ebk.v.readySub`

- **en** (source, Claude's): Nothing Beuk checked will block your upload, and every rule the store states as a must passed. The warnings and recommendations below are still worth a look.
- **es** Español: `Nada de lo que Beuk comprobó bloqueará tu subida, y se cumple cada regla que la tienda da como obligatoria. Los avisos y recomendaciones de abajo siguen mereciendo un vistazo.`
- **fr** Français: `Rien de ce que Beuk a vérifié ne bloquera votre envoi, et chaque règle que la boutique donne comme obligatoire est respectée. Les avertissements et recommandations ci-dessous méritent tout de même un coup d’œil.`
- **de** Deutsch: `Nichts, was Beuk geprüft hat, blockiert deinen Upload, und jede Regel, die der Shop als Pflicht nennt, ist erfüllt. Die Warnungen und Empfehlungen unten lohnen trotzdem einen Blick.`
- **it** Italiano: `Nulla di ciò che Beuk ha verificato bloccherà il tuo caricamento, e ogni regola che lo store indica come obbligatoria è rispettata. Gli avvisi e le raccomandazioni qui sotto meritano comunque un'occhiata.`
- **pt** Português: `Nada do que o Beuk verificou vai bloquear o seu envio, e cada regra que a loja dá como obrigatória está cumprida. Os avisos e recomendações abaixo continuam a merecer um olhar.`
- **nl** Nederlands: `Niets wat Beuk controleerde blokkeert je upload, en elke regel die de winkel als verplicht noemt is gehaald. De waarschuwingen en aanbevelingen hieronder zijn toch een blik waard.`
- **pl** Polski: `Nic, co sprawdził Beuk, nie zablokuje przesłania, a każda zasada, którą sklep podaje jako obowiązkową, jest spełniona. Ostrzeżenia i zalecenia poniżej i tak warto przejrzeć.`
- **ru** Русский: `Ничто из проверенного Beuk не заблокирует загрузку, и каждое правило, которое магазин называет обязательным, выполнено. На предупреждения и рекомендации ниже всё же стоит взглянуть.`
- **tr** Türkçe: `Beuk'un denetlediği hiçbir şey yüklemenizi engellemeyecek ve mağazanın zorunlu dediği her kural karşılanıyor. Aşağıdaki uyarılara ve önerilere yine de göz atmaya değer.`
- **ar** العربية: `لا شيء مما فحصه Beuk سيمنع رفعك، وكل قاعدة يذكرها المتجر على أنها لازمة متحققة. التحذيرات والتوصيات أدناه تستحق نظرة مع ذلك.`
- **hi** हिन्दी: `Beuk ने जो जाँचा उसमें कुछ भी आपका अपलोड नहीं रोकेगा, और स्टोर जिन नियमों को ज़रूरी बताता है वे सब पूरे हैं। नीचे की चेतावनियाँ और सलाह फिर भी एक बार देख लें।`
- **mr** मराठी: `Beuk ने तपासलेल्यापैकी काहीही तुमचे अपलोड अडवणार नाही, आणि स्टोअर ज्या नियमांना आवश्यक म्हणते ते सगळे पूर्ण आहेत. खालचे इशारे आणि सल्ले तरीही एकदा पाहा.`
- **ja** 日本語: `Beuk が確認した中に入稿を妨げるものはなく、ストアが必須とするルールはすべて満たしています。下の注意と推奨事項も一度ご覧ください。`
- **zh-Hans** 简体中文: `Beuk 检查的内容中没有会阻止上传的问题，商店列为必须的每条规则都已满足。下面的提醒和建议仍值得一看。`

### `store.ebk.v.notReady`

- **en** (source, Claude's): Not ready for {store} (eBook)
- **es** Español: `No está listo para {store} (libro electrónico)`
- **fr** Français: `Pas prêt pour {store} (livre numérique)`
- **de** Deutsch: `Nicht bereit für {store} (E-Book)`
- **it** Italiano: `Non pronto per {store} (eBook)`
- **pt** Português: `Não está pronto para a {store} (livro eletrónico)`
- **nl** Nederlands: `Niet klaar voor {store} (e-book)`
- **pl** Polski: `Niegotowe dla {store} (e-book)`
- **ru** Русский: `Не готово для {store} (электронная книга)`
- **tr** Türkçe: `{store} için hazır değil (e-kitap)`
- **ar** العربية: `غير جاهز لـ {store} (كتاب إلكتروني)`
- **hi** हिन्दी: `{store} के लिए तैयार नहीं (ई-बुक)`
- **mr** मराठी: `{store} साठी तयार नाही (ई-बुक)`
- **ja** 日本語: `{store} にはまだ入稿できません（電子書籍）`
- **zh-Hans** 简体中文: `尚不能上架 {store}（电子书）`

### `store.ebk.v.notReadySub`

- **en** (source, Claude's): At least one line below will block your upload. Each says what Beuk found and what the store says.
- **es** Español: `Al menos una línea de abajo bloqueará tu subida. Cada una dice qué encontró Beuk y qué dice la tienda.`
- **fr** Français: `Au moins une ligne ci-dessous bloquera votre envoi. Chacune dit ce que Beuk a trouvé et ce que dit la boutique.`
- **de** Deutsch: `Mindestens eine Zeile unten blockiert deinen Upload. Jede sagt, was Beuk gefunden hat und was der Shop sagt.`
- **it** Italiano: `Almeno una riga qui sotto bloccherà il tuo caricamento. Ognuna dice cosa ha trovato Beuk e cosa dice lo store.`
- **pt** Português: `Pelo menos uma linha abaixo vai bloquear o seu envio. Cada uma diz o que o Beuk encontrou e o que a loja diz.`
- **nl** Nederlands: `Minstens één regel hieronder blokkeert je upload. Elke regel zegt wat Beuk vond en wat de winkel zegt.`
- **pl** Polski: `Co najmniej jeden wiersz poniżej zablokuje przesłanie. Każdy mówi, co znalazł Beuk i co mówi sklep.`
- **ru** Русский: `Как минимум одна строка ниже заблокирует загрузку. В каждой сказано, что нашёл Beuk и что говорит магазин.`
- **tr** Türkçe: `Aşağıdaki satırlardan en az biri yüklemenizi engelleyecek. Her biri Beuk'un ne bulduğunu ve mağazanın ne dediğini söyler.`
- **ar** العربية: `سطر واحد على الأقل أدناه سيمنع رفعك. كل سطر يقول ما وجده Beuk وما يقوله المتجر.`
- **hi** हिन्दी: `नीचे कम से कम एक पंक्ति आपका अपलोड रोकेगी। हर पंक्ति बताती है कि Beuk को क्या मिला और स्टोर क्या कहता है।`
- **mr** मराठी: `खालीलपैकी किमान एक ओळ तुमचे अपलोड अडवेल. प्रत्येक ओळ सांगते की Beuk ला काय सापडले आणि स्टोअर काय म्हणते.`
- **ja** 日本語: `下の行のうち少なくとも1つが入稿を妨げます。各行に Beuk が見つけたこととストアの記述を示しています。`
- **zh-Hans** 简体中文: `下面至少有一行会阻止你上传。每一行都写明 Beuk 发现了什么以及商店怎么说。`

### `store.ebk.v.checkBefore`

- **en** (source, Claude's): Check before upload: {store} (eBook)
- **es** Español: `Revisa antes de subir: {store} (libro electrónico)`
- **fr** Français: `À vérifier avant l’envoi : {store} (livre numérique)`
- **de** Deutsch: `Vor dem Upload prüfen: {store} (E-Book)`
- **it** Italiano: `Controlla prima del caricamento: {store} (eBook)`
- **pt** Português: `Verifique antes de enviar: {store} (livro eletrónico)`
- **nl** Nederlands: `Controleer voor de upload: {store} (e-book)`
- **pl** Polski: `Sprawdź przed przesłaniem: {store} (e-book)`
- **ru** Русский: `Проверьте перед загрузкой: {store} (электронная книга)`
- **tr** Türkçe: `Yüklemeden önce denetleyin: {store} (e-kitap)`
- **ar** العربية: `افحص قبل الرفع: {store} (كتاب إلكتروني)`
- **hi** हिन्दी: `अपलोड से पहले जाँचें: {store} (ई-बुक)`
- **mr** मराठी: `अपलोडपूर्वी तपासा: {store} (ई-बुक)`
- **ja** 日本語: `入稿前に確認してください：{store}（電子書籍）`
- **zh-Hans** 简体中文: `上传前请检查：{store}（电子书）`

### `store.ebk.v.checkBeforeSub`

- **en** (source, Claude's): The store says the lines below must be so but doesn't say what happens if they aren't, or Beuk couldn't check them. Fix them, or check them with the store, before you upload.
- **es** Español: `La tienda dice que lo de las líneas de abajo debe cumplirse, pero no qué pasa si no se cumple, o Beuk no pudo comprobarlo. Corrígelo, o compruébalo con la tienda, antes de subir.`
- **fr** Français: `La boutique dit que les lignes ci-dessous doivent être respectées sans dire ce qui se passe sinon, ou Beuk n’a pas pu les vérifier. Corrigez-les, ou vérifiez-les auprès de la boutique, avant l’envoi.`
- **de** Deutsch: `Der Shop sagt, dass die Zeilen unten so sein müssen, aber nicht, was sonst passiert, oder Beuk konnte sie nicht prüfen. Behebe sie oder kläre sie mit dem Shop, bevor du hochlädst.`
- **it** Italiano: `Lo store dice che le righe qui sotto devono essere rispettate ma non cosa succede altrimenti, oppure Beuk non ha potuto verificarle. Correggile, o verificale con lo store, prima di caricare.`
- **pt** Português: `A loja diz que as linhas abaixo têm de se cumprir, mas não o que acontece se não se cumprirem, ou o Beuk não as conseguiu verificar. Corrija-as, ou confirme-as com a loja, antes de enviar.`
- **nl** Nederlands: `De winkel zegt dat de regels hieronder zo moeten zijn, maar niet wat er anders gebeurt, of Beuk kon ze niet controleren. Los ze op, of controleer ze bij de winkel, voordat je uploadt.`
- **pl** Polski: `Sklep mówi, że wiersze poniżej muszą być spełnione, ale nie mówi, co się stanie, jeśli nie są, albo Beuk nie mógł ich sprawdzić. Popraw je lub sprawdź je ze sklepem przed przesłaniem.`
- **ru** Русский: `Магазин говорит, что строки ниже должны выполняться, но не говорит, что будет, если нет, или Beuk не смог их проверить. Исправьте их или уточните у магазина перед загрузкой.`
- **tr** Türkçe: `Mağaza aşağıdaki satırların öyle olması gerektiğini söylüyor ama olmazsa ne olacağını söylemiyor, ya da Beuk bunları denetleyemedi. Yüklemeden önce düzeltin ya da mağazayla doğrulayın.`
- **ar** العربية: `يقول المتجر إن الأسطر أدناه لازمة لكنه لا يقول ما يحدث إن لم تتحقق، أو لم يستطع Beuk فحصها. أصلحها أو تحقّق منها مع المتجر قبل الرفع.`
- **hi** हिन्दी: `स्टोर कहता है कि नीचे की पंक्तियाँ ज़रूरी हैं, पर यह नहीं बताता कि न होने पर क्या होगा, या Beuk उन्हें जाँच नहीं सका। अपलोड से पहले उन्हें ठीक करें, या स्टोर से पक्का करें।`
- **mr** मराठी: `स्टोअर म्हणते की खालच्या ओळी आवश्यक आहेत, पण त्या नसल्या तर काय होते ते सांगत नाही, किंवा Beuk त्या तपासू शकला नाही. अपलोडपूर्वी त्या दुरुस्त करा, किंवा स्टोअरकडून खात्री करा.`
- **ja** 日本語: `下の行はストアが必須としながら、守らない場合どうなるかを示していないもの、または Beuk が確認できなかったものです。入稿前に直すか、ストアに確認してください。`
- **zh-Hans** 简体中文: `商店说下面这些必须做到，却没有说做不到会怎样，或者 Beuk 无法检查它们。上传前请修正，或向商店确认。`

### `store.ebk.v.checkKp`

- **en** (source, Claude's): Check in Kindle Previewer: {store} (eBook)
- **es** Español: `Revisa en Kindle Previewer: {store} (libro electrónico)`
- **fr** Français: `À vérifier dans Kindle Previewer : {store} (livre numérique)`
- **de** Deutsch: `In Kindle Previewer prüfen: {store} (E-Book)`
- **it** Italiano: `Controlla in Kindle Previewer: {store} (eBook)`
- **pt** Português: `Verifique no Kindle Previewer: {store} (livro eletrónico)`
- **nl** Nederlands: `Controleer in Kindle Previewer: {store} (e-book)`
- **pl** Polski: `Sprawdź w Kindle Previewer: {store} (e-book)`
- **ru** Русский: `Проверьте в Kindle Previewer: {store} (электронная книга)`
- **tr** Türkçe: `Kindle Previewer'da denetleyin: {store} (e-kitap)`
- **ar** العربية: `افحص في Kindle Previewer: {store} (كتاب إلكتروني)`
- **hi** हिन्दी: `Kindle Previewer में जाँचें: {store} (ई-बुक)`
- **mr** मराठी: `Kindle Previewer मध्ये तपासा: {store} (ई-बुक)`
- **ja** 日本語: `Kindle Previewer で確認してください：{store}（電子書籍）`
- **zh-Hans** 简体中文: `请在 Kindle Previewer 中检查：{store}（电子书）`

### `store.ebk.v.checkKpSub`

- **en** (source, Claude's): Beuk's own checks found nothing to fix first. Kindle Previewer runs Amazon's conversion, which Beuk can't run: open the file in it, then tick the line below.
- **es** Español: `Las comprobaciones de Beuk no encontraron nada que corregir antes. Kindle Previewer hace la conversión de Amazon, que Beuk no puede hacer: abre el archivo en él y marca la línea de abajo.`
- **fr** Français: `Les vérifications de Beuk n’ont rien trouvé à corriger d’abord. Kindle Previewer effectue la conversion d’Amazon, que Beuk ne peut pas effectuer : ouvrez-y le fichier, puis cochez la ligne ci-dessous.`
- **de** Deutsch: `Beuks eigene Prüfungen haben nichts gefunden, was vorher zu beheben wäre. Kindle Previewer führt Amazons Konvertierung aus, die Beuk nicht ausführen kann: Öffne die Datei darin und hake dann die Zeile unten ab.`
- **it** Italiano: `Le verifiche di Beuk non hanno trovato nulla da correggere prima. Kindle Previewer esegue la conversione di Amazon, che Beuk non può eseguire: apri il file lì, poi spunta la riga qui sotto.`
- **pt** Português: `As verificações do Beuk não encontraram nada a corrigir antes. O Kindle Previewer faz a conversão da Amazon, que o Beuk não consegue fazer: abra o ficheiro nele e depois marque a linha abaixo.`
- **nl** Nederlands: `Beuks eigen controles vonden niets om eerst op te lossen. Kindle Previewer voert Amazons conversie uit, die Beuk niet kan uitvoeren: open het bestand erin en vink dan de regel hieronder aan.`
- **pl** Polski: `Własne sprawdzenia Beuka nie znalazły nic do poprawienia najpierw. Kindle Previewer wykonuje konwersję Amazona, której Beuk wykonać nie może: otwórz w nim plik, a potem zaznacz wiersz poniżej.`
- **ru** Русский: `Собственные проверки Beuk не нашли ничего, что нужно исправить сначала. Kindle Previewer выполняет конвертацию Amazon, которую Beuk выполнить не может: откройте в нём файл, затем отметьте строку ниже.`
- **tr** Türkçe: `Beuk'un kendi denetimleri önce düzeltilecek bir şey bulmadı. Kindle Previewer, Beuk'un çalıştıramadığı Amazon dönüştürmesini yapar: dosyayı orada açın, sonra aşağıdaki satırı işaretleyin.`
- **ar** العربية: `لم تجد فحوص Beuk نفسها شيئًا يجب إصلاحه أولًا. يُجري Kindle Previewer تحويل Amazon الذي لا يستطيع Beuk إجراءه: افتح الملف فيه، ثم ضع علامة على السطر أدناه.`
- **hi** हिन्दी: `Beuk की अपनी जाँचों में पहले ठीक करने लायक कुछ नहीं मिला। Kindle Previewer Amazon का बदलाव (कन्वर्ज़न) चलाता है, जो Beuk नहीं चला सकता: फ़ाइल उसमें खोलें, फिर नीचे की पंक्ति पर टिक करें।`
- **mr** मराठी: `Beuk च्या स्वतःच्या तपासण्यांत आधी दुरुस्त करण्यासारखे काही सापडले नाही. Kindle Previewer Amazon चे रूपांतर चालवतो, जे Beuk चालवू शकत नाही: फाइल त्यात उघडा, मग खालच्या ओळीवर टिक करा.`
- **ja** 日本語: `Beuk 自身の確認では、先に直すべきものは見つかりませんでした。Kindle Previewer は Beuk では実行できない Amazon の変換を行います。ファイルを開いて確認し、下の行にチェックを入れてください。`
- **zh-Hans** 简体中文: `Beuk 自己的检查没有发现需要先修正的问题。Kindle Previewer 会执行 Beuk 无法执行的亚马逊转换：在其中打开文件，然后勾选下面这一行。`

### `store.ebk.facts`

- **en** (source, Claude's): Checked {file}, the file Beuk builds for {store} · {date}
- **es** Español: `Se comprobó {file}, el archivo que Beuk prepara para {store} · {date}`
- **fr** Français: `Vérifié : {file}, le fichier que Beuk prépare pour {store} · {date}`
- **de** Deutsch: `Geprüft: {file}, die Datei, die Beuk für {store} erstellt · {date}`
- **it** Italiano: `Verificato {file}, il file che Beuk prepara per {store} · {date}`
- **pt** Português: `Verificado {file}, o ficheiro que o Beuk prepara para a {store} · {date}`
- **nl** Nederlands: `Gecontroleerd: {file}, het bestand dat Beuk voor {store} maakt · {date}`
- **pl** Polski: `Sprawdzono {file}, plik, który Beuk przygotowuje dla {store} · {date}`
- **ru** Русский: `Проверен {file}, файл, который Beuk готовит для {store} · {date}`
- **tr** Türkçe: `Denetlenen: {file}, Beuk'un {store} için hazırladığı dosya · {date}`
- **ar** العربية: `فُحص {file}، الملف الذي يُعدّه Beuk لـ {store} · {date}`
- **hi** हिन्दी: `जाँची गई {file}, वह फ़ाइल जो Beuk {store} के लिए बनाता है · {date}`
- **mr** मराठी: `तपासलेली {file}, Beuk {store} साठी बनवतो ती फाइल · {date}`
- **ja** 日本語: `確認したファイル：{file}（Beuk が {store} 向けに作るファイル）・{date}`
- **zh-Hans** 简体中文: `已检查 {file}，即 Beuk 为 {store} 生成的文件 · {date}`

### `store.ebk.sev.block`

- **en** (source, Claude's): Will block your upload
- **es** Español: `Bloqueará tu subida`
- **fr** Français: `Bloquera votre envoi`
- **de** Deutsch: `Blockiert deinen Upload`
- **it** Italiano: `Bloccherà il caricamento`
- **pt** Português: `Vai bloquear o envio`
- **nl** Nederlands: `Blokkeert je upload`
- **pl** Polski: `Zablokuje przesłanie`
- **ru** Русский: `Заблокирует загрузку`
- **tr** Türkçe: `Yüklemenizi engelleyecek`
- **ar** العربية: `سيمنع رفعك`
- **hi** हिन्दी: `आपका अपलोड रोकेगा`
- **mr** मराठी: `तुमचे अपलोड अडवेल`
- **ja** 日本語: `入稿できなくなります`
- **zh-Hans** 简体中文: `会阻止上传`

### `store.ebk.sev.warn`

- **en** (source, Claude's): May get a warning or quality notice
- **es** Español: `Puede recibir un aviso de calidad`
- **fr** Français: `Peut valoir un avertissement qualité`
- **de** Deutsch: `Kann eine Qualitätswarnung bringen`
- **it** Italiano: `Può ricevere un avviso di qualità`
- **pt** Português: `Pode receber um aviso de qualidade`
- **nl** Nederlands: `Kan een kwaliteitswaarschuwing krijgen`
- **pl** Polski: `Może dostać ostrzeżenie o jakości`
- **ru** Русский: `Может получить предупреждение о качестве`
- **tr** Türkçe: `Kalite uyarısı alabilir`
- **ar** العربية: `قد يتلقى تحذيرًا أو إشعار جودة`
- **hi** हिन्दी: `क्वालिटी चेतावनी मिल सकती है`
- **mr** मराठी: `गुणवत्तेचा इशारा मिळू शकतो`
- **ja** 日本語: `品質に関する警告を受ける可能性`
- **zh-Hans** 简体中文: `可能收到质量警告`

### `store.ebk.sev.rec`

- **en** (source, Claude's): Recommended
- **es** Español: `Recomendado`
- **fr** Français: `Recommandé`
- **de** Deutsch: `Empfohlen`
- **it** Italiano: `Consigliato`
- **pt** Português: `Recomendado`
- **nl** Nederlands: `Aanbevolen`
- **pl** Polski: `Zalecane`
- **ru** Русский: `Рекомендуется`
- **tr** Türkçe: `Önerilir`
- **ar** العربية: `مُوصى به`
- **hi** हिन्दी: `सलाह`
- **mr** मराठी: `सल्ला`
- **ja** 日本語: `推奨`
- **zh-Hans** 简体中文: `建议`

### `store.ebk.sev.ns`

- **en** (source, Claude's): Not stated by the store
- **es** Español: `La tienda no lo indica`
- **fr** Français: `Non précisé par la boutique`
- **de** Deutsch: `Vom Shop nicht angegeben`
- **it** Italiano: `Non indicato dallo store`
- **pt** Português: `Não indicado pela loja`
- **nl** Nederlands: `Niet vermeld door de winkel`
- **pl** Polski: `Sklep tego nie określa`
- **ru** Русский: `Магазин не уточняет`
- **tr** Türkçe: `Mağaza belirtmiyor`
- **ar** العربية: `لم يحدده المتجر`
- **hi** हिन्दी: `स्टोर ने नहीं बताया`
- **mr** मराठी: `स्टोअरने सांगितलेले नाही`
- **ja** 日本語: `ストアの記載なし`
- **zh-Hans** 简体中文: `商店未说明`

### `store.ebk.lookH`

- **en** (source, Claude's): To look at
- **es** Español: `Para revisar`
- **fr** Français: `À regarder`
- **de** Deutsch: `Anzusehen`
- **it** Italiano: `Da guardare`
- **pt** Português: `Para rever`
- **nl** Nederlands: `Om naar te kijken`
- **pl** Polski: `Do przejrzenia`
- **ru** Русский: `Что посмотреть`
- **tr** Türkçe: `Bakılacaklar`
- **ar** العربية: `للمراجعة`
- **hi** हिन्दी: `देखने लायक`
- **mr** मराठी: `पाहण्यासारखे`
- **ja** 日本語: `確認が必要な項目`
- **zh-Hans** 简体中文: `需要查看`

### `store.ebk.passedH`

- **en** (source, Claude's): Passed or does not apply: {k}
- **es** Español: `Aprobado o no aplica: {k}`
- **fr** Français: `Réussi ou sans objet : {k}`
- **de** Deutsch: `Bestanden oder entfällt: {k}`
- **it** Italiano: `Superato o non si applica: {k}`
- **pt** Português: `Aprovado ou não se aplica: {k}`
- **nl** Nederlands: `Geslaagd of niet van toepassing: {k}`
- **pl** Polski: `Zaliczone lub nie dotyczy: {k}`
- **ru** Русский: `Пройдено или не относится: {k}`
- **tr** Türkçe: `Geçen ya da geçerli olmayan: {k}`
- **ar** العربية: `ناجح أو لا ينطبق: {k}`
- **hi** हिन्दी: `पास या लागू नहीं: {k}`
- **mr** मराठी: `पास किंवा लागू नाही: {k}`
- **ja** 日本語: `合格または対象外：{k}`
- **zh-Hans** 简体中文: `通过或不适用：{k}`

### `store.ebk.tellH`

- **en** (source, Claude's): Before you upload
- **es** Español: `Antes de subir`
- **fr** Français: `Avant l’envoi`
- **de** Deutsch: `Vor dem Upload`
- **it** Italiano: `Prima del caricamento`
- **pt** Português: `Antes de enviar`
- **nl** Nederlands: `Voor je uploadt`
- **pl** Polski: `Przed przesłaniem`
- **ru** Русский: `Перед загрузкой`
- **tr** Türkçe: `Yüklemeden önce`
- **ar** العربية: `قبل أن ترفع`
- **hi** हिन्दी: `अपलोड से पहले`
- **mr** मराठी: `अपलोड करण्यापूर्वी`
- **ja** 日本語: `入稿の前に`
- **zh-Hans** 简体中文: `上传之前`

### `store.ebk.tellSub`

- **en** (source, Claude's): Things Beuk can't check, each in {store}'s own words.
- **es** Español: `Lo que Beuk no puede comprobar, cada punto con las palabras de {store}.`
- **fr** Français: `Ce que Beuk ne peut pas vérifier, chaque point dans les mots de {store}.`
- **de** Deutsch: `Was Beuk nicht prüfen kann, jeweils in den Worten von {store}.`
- **it** Italiano: `Ciò che Beuk non può verificare, ogni punto con le parole di {store}.`
- **pt** Português: `O que o Beuk não consegue verificar, cada ponto nas palavras da {store}.`
- **nl** Nederlands: `Wat Beuk niet kan controleren, elk punt in de woorden van {store}.`
- **pl** Polski: `To, czego Beuk nie może sprawdzić, każdy punkt słowami {store}.`
- **ru** Русский: `То, что Beuk не может проверить, каждый пункт словами {store}.`
- **tr** Türkçe: `Beuk'un denetleyemediği şeyler, her biri {store} mağazasının kendi sözleriyle.`
- **ar** العربية: `أمور لا يستطيع Beuk فحصها، كلٌّ منها بكلمات {store} نفسه.`
- **hi** हिन्दी: `जो Beuk नहीं जाँच सकता, हर बात {store} के अपने शब्दों में।`
- **mr** मराठी: `Beuk जे तपासू शकत नाही ते, प्रत्येक मुद्दा {store} च्या स्वतःच्या शब्दांत.`
- **ja** 日本語: `Beuk が確認できないこと。それぞれ {store} 自身の文言で示します。`
- **zh-Hans** 简体中文: `Beuk 无法检查的事项，每一条都用 {store} 自己的原话。`

### `store.ebk.source`

- **en** (source, Claude's): Source: {src}
- **es** Español: `Fuente: {src}`
- **fr** Français: `Source : {src}`
- **de** Deutsch: `Quelle: {src}`
- **it** Italiano: `Fonte: {src}`
- **pt** Português: `Fonte: {src}`
- **nl** Nederlands: `Bron: {src}`
- **pl** Polski: `Źródło: {src}`
- **ru** Русский: `Источник: {src}`
- **tr** Türkçe: `Kaynak: {src}`
- **ar** العربية: `المصدر: {src}`
- **hi** हिन्दी: `स्रोत: {src}`
- **mr** मराठी: `स्रोत: {src}`
- **ja** 日本語: `出典：{src}`
- **zh-Hans** 简体中文: `来源：{src}`

### `store.ebk.more`

- **en** (source, Claude's): and {k} more
- **es** Español: `y {k} más`
- **fr** Français: `et {k} de plus`
- **de** Deutsch: `und {k} weitere`
- **it** Italiano: `e altri {k}`
- **pt** Português: `e mais {k}`
- **nl** Nederlands: `en nog {k}`
- **pl** Polski: `i jeszcze {k}`
- **ru** Русский: `и ещё {k}`
- **tr** Türkçe: `ve {k} tane daha`
- **ar** العربية: `و{k} غيرها`
- **hi** हिन्दी: `और {k}`
- **mr** मराठी: `आणि आणखी {k}`
- **ja** 日本語: `ほか {k} 件`
- **zh-Hans** 简体中文: `还有 {k} 项`

### `store.ebk.sameAs`

- **en** (source, Claude's): Same finding as “{name}” above.
- **es** Español: `El mismo hallazgo que «{name}», más arriba.`
- **fr** Français: `Même constat que « {name} », plus haut.`
- **de** Deutsch: `Derselbe Befund wie bei „{name}“ oben.`
- **it** Italiano: `Stesso risultato di «{name}», più su.`
- **pt** Português: `A mesma conclusão que «{name}», mais acima.`
- **nl** Nederlands: `Dezelfde bevinding als bij ‘{name}’ hierboven.`
- **pl** Polski: `To samo co w „{name}” wyżej.`
- **ru** Русский: `То же, что в строке «{name}» выше.`
- **tr** Türkçe: `Yukarıdaki “{name}” ile aynı bulgu.`
- **ar** العربية: `النتيجة نفسها كما في «{name}» أعلاه.`
- **hi** हिन्दी: `ऊपर “{name}” जैसा ही नतीजा।`
- **mr** मराठी: `वरच्या “{name}” सारखाच निष्कर्ष.`
- **ja** 日本語: `上の「{name}」と同じ結果です。`
- **zh-Hans** 简体中文: `与上面的“{name}”结果相同。`

### `store.ebk.note.confirm`

- **en** (source, Claude's): KDP's own pages disagree or leave this unclear, so Beuk shows it as a warning, never a fail, until it is settled.
- **es** Español: `Las propias páginas de KDP se contradicen o no lo dejan claro, así que Beuk lo muestra como aviso, nunca como fallo, hasta que se aclare.`
- **fr** Français: `Les pages de KDP se contredisent ou restent floues sur ce point ; Beuk l’affiche donc comme avertissement, jamais comme échec, jusqu’à ce que ce soit tranché.`
- **de** Deutsch: `KDPs eigene Seiten widersprechen sich hier oder lassen es offen; deshalb zeigt Beuk es als Warnung, nie als Fehler, bis es geklärt ist.`
- **it** Italiano: `Le pagine di KDP si contraddicono o non sono chiare su questo, quindi Beuk lo mostra come avviso, mai come errore, finché non sarà chiarito.`
- **pt** Português: `As próprias páginas da KDP contradizem-se ou não são claras sobre isto, por isso o Beuk mostra-o como aviso, nunca como falha, até ficar esclarecido.`
- **nl** Nederlands: `KDP’s eigen pagina’s spreken elkaar hier tegen of laten het open, dus toont Beuk dit als waarschuwing, nooit als fout, tot het is opgehelderd.`
- **pl** Polski: `Strony KDP są tu ze sobą sprzeczne albo niejasne, więc Beuk pokazuje to jako ostrzeżenie, nigdy jako błąd, dopóki sprawa się nie wyjaśni.`
- **ru** Русский: `Собственные страницы KDP здесь противоречат друг другу или неясны, поэтому Beuk показывает это как предупреждение, а не ошибку, пока вопрос не решён.`
- **tr** Türkçe: `KDP'nin kendi sayfaları burada çelişiyor ya da net değil; bu yüzden Beuk bunu netleşene kadar hata değil, uyarı olarak gösterir.`
- **ar** العربية: `صفحات KDP نفسها متناقضة أو غير واضحة هنا، لذا يعرض Beuk هذا تحذيرًا لا إخفاقًا أبدًا، حتى يُحسم الأمر.`
- **hi** हिन्दी: `KDP के अपने पेज यहाँ आपस में मेल नहीं खाते या साफ़ नहीं हैं, इसलिए जब तक बात साफ़ न हो, Beuk इसे फ़ेल नहीं, चेतावनी दिखाता है।`
- **mr** मराठी: `KDP ची स्वतःचीच पाने इथे एकमेकांशी जुळत नाहीत किंवा स्पष्ट नाहीत, म्हणून हे स्पष्ट होईपर्यंत Beuk याला फेल नव्हे, इशारा म्हणून दाखवतो.`
- **ja** 日本語: `KDP 自身のページ同士で記述が食い違っているか、はっきりしないため、決着するまで Beuk は不合格ではなく注意として表示します。`
- **zh-Hans** 简体中文: `KDP 自己的页面在这一点上互相矛盾或说得不清楚，因此在弄清之前，Beuk 只将其显示为提醒，绝不判为未通过。`

### `store.ebk.note.beuk`

- **en** (source, Claude's): Beuk's own stylesheet does this, in every Beuk eBook. Beuk isn't sure KDP's body-text rule covers this use and is confirming it; until then it's a warning and doesn't decide whether the book is ready.
- **es** Español: `Lo hace la propia hoja de estilos de Beuk, en cada libro electrónico de Beuk. Beuk no está seguro de que la regla de KDP sobre el texto principal cubra este uso y lo está confirmando; hasta entonces es un aviso y no decide si el libro está listo.`
- **fr** Français: `C’est la feuille de style de Beuk qui fait cela, dans chaque livre numérique Beuk. Beuk n’est pas sûr que la règle de KDP sur le texte courant couvre cet usage et le fait confirmer ; d’ici là, c’est un avertissement qui ne décide pas si le livre est prêt.`
- **de** Deutsch: `Das macht Beuks eigenes Stylesheet, in jedem Beuk-E-Book. Beuk ist nicht sicher, ob die KDP-Regel zum Fließtext diesen Gebrauch erfasst, und lässt es klären; bis dahin ist es eine Warnung und entscheidet nicht, ob das Buch bereit ist.`
- **it** Italiano: `Lo fa il foglio di stile di Beuk, in ogni eBook di Beuk. Beuk non è sicuro che la regola di KDP sul testo principale copra questo uso e lo sta verificando; fino ad allora è un avviso e non decide se il libro è pronto.`
- **pt** Português: `É a própria folha de estilos do Beuk que faz isto, em cada livro eletrónico do Beuk. O Beuk não tem a certeza de que a regra da KDP sobre o texto principal abranja este uso e está a confirmá-lo; até lá é um aviso e não decide se o livro está pronto.`
- **nl** Nederlands: `Beuks eigen stylesheet doet dit, in elk Beuk-e-book. Beuk weet niet zeker of de KDP-regel voor de lopende tekst dit gebruik dekt en laat het bevestigen; tot dan is het een waarschuwing en beslist het niet of het boek klaar is.`
- **pl** Polski: `Robi to własny arkusz stylów Beuk, w każdym e-booku Beuk. Beuk nie ma pewności, czy reguła KDP dotycząca tekstu głównego obejmuje takie użycie, i to potwierdza; do tego czasu to ostrzeżenie, które nie rozstrzyga, czy książka jest gotowa.`
- **ru** Русский: `Так делает собственная таблица стилей Beuk, в каждой электронной книге Beuk. Beuk не уверен, что правило KDP об основном тексте распространяется на такое использование, и уточняет это; до тех пор это предупреждение, и оно не решает, готова ли книга.`
- **tr** Türkçe: `Bunu Beuk'un kendi stil sayfası yapar, her Beuk e-kitabında. Beuk, KDP'nin gövde metni kuralının bu kullanımı kapsayıp kapsamadığından emin değil ve bunu doğruluyor; o zamana kadar bu bir uyarıdır ve kitabın hazır olup olmadığına karar vermez.`
- **ar** العربية: `تفعل هذا ورقة أنماط Beuk نفسها، في كل كتاب إلكتروني من Beuk. لا يتأكد Beuk من أن قاعدة KDP الخاصة بنص المتن تشمل هذا الاستخدام، وهو يتحقق من ذلك؛ وحتى ذلك الحين يبقى تحذيرًا ولا يقرر ما إذا كان الكتاب جاهزًا.`
- **hi** हिन्दी: `यह Beuk की अपनी स्टाइलशीट करती है, हर Beuk ई-बुक में। Beuk को पक्का नहीं है कि मुख्य पाठ के बारे में KDP का नियम इस उपयोग पर लागू होता है, और वह इसकी पुष्टि कर रहा है; तब तक यह एक चेतावनी है और यह तय नहीं करती कि किताब तैयार है या नहीं।`
- **mr** मराठी: `हे Beuk ची स्वतःची स्टाइलशीट करते, प्रत्येक Beuk ई-बुकमध्ये. मुख्य मजकुराबद्दलचा KDP चा नियम या वापराला लागू होतो की नाही याची Beuk ला खात्री नाही, आणि तो याची खात्री करत आहे; तोपर्यंत ही एक सूचना आहे आणि पुस्तक तयार आहे की नाही हे ती ठरवत नाही.`
- **ja** 日本語: `これは Beuk 自身のスタイルシートが、すべての Beuk 電子書籍で行っています。本文についての KDP のルールがこの使い方に当てはまるか Beuk は確信がなく、確認中です。それまでは警告で、本の準備ができているかの判定には使いません。`
- **zh-Hans** 简体中文: `这是 Beuk 自己的样式表所做的，在每本 Beuk 电子书中都是如此。Beuk 不确定 KDP 关于正文的规则是否涵盖这种用法，正在确认；在此之前它只是警告，不决定书是否已准备好。`

### `store.ebk.note.hidden`

- **en** (source, Claude's): Beuk hides its list of landmarks with the HTML hidden attribute. KDP names display: none and hidden values; Beuk isn't sure the rule covers this use and is confirming it; until then it's a warning and doesn't decide whether the book is ready.
- **es** Español: `Beuk oculta su lista de puntos de referencia con el atributo HTML hidden. KDP menciona los valores display: none y hidden; Beuk no está seguro de que la regla cubra este uso y lo está confirmando; hasta entonces es un aviso y no decide si el libro está listo.`
- **fr** Français: `Beuk masque sa liste de repères avec l’attribut HTML hidden. KDP cite les valeurs display: none et hidden ; Beuk n’est pas sûr que la règle couvre cet usage et le fait confirmer ; d’ici là, c’est un avertissement qui ne décide pas si le livre est prêt.`
- **de** Deutsch: `Beuk verbirgt seine Liste der Orientierungspunkte mit dem HTML-Attribut hidden. KDP nennt die Werte display: none und hidden; Beuk ist nicht sicher, ob die Regel diesen Gebrauch erfasst, und lässt es klären; bis dahin ist es eine Warnung und entscheidet nicht, ob das Buch bereit ist.`
- **it** Italiano: `Beuk nasconde il suo elenco dei punti di riferimento con l'attributo HTML hidden. KDP cita i valori display: none e hidden; Beuk non è sicuro che la regola copra questo uso e lo sta verificando; fino ad allora è un avviso e non decide se il libro è pronto.`
- **pt** Português: `O Beuk esconde a sua lista de pontos de referência com o atributo HTML hidden. A KDP refere os valores display: none e hidden; o Beuk não tem a certeza de que a regra abranja este uso e está a confirmá-lo; até lá é um aviso e não decide se o livro está pronto.`
- **nl** Nederlands: `Beuk verbergt zijn lijst met oriëntatiepunten met het HTML-attribuut hidden. KDP noemt de waarden display: none en hidden; Beuk weet niet zeker of de regel dit gebruik dekt en laat het bevestigen; tot dan is het een waarschuwing en beslist het niet of het boek klaar is.`
- **pl** Polski: `Beuk ukrywa swoją listę punktów orientacyjnych atrybutem HTML hidden. KDP wymienia wartości display: none i hidden; Beuk nie ma pewności, czy reguła obejmuje takie użycie, i to potwierdza; do tego czasu to ostrzeżenie, które nie rozstrzyga, czy książka jest gotowa.`
- **ru** Русский: `Beuk скрывает свой список ориентиров HTML-атрибутом hidden. KDP называет значения display: none и hidden; Beuk не уверен, что правило распространяется на такое использование, и уточняет это; до тех пор это предупреждение, и оно не решает, готова ли книга.`
- **tr** Türkçe: `Beuk, yer işaretleri listesini HTML hidden özniteliğiyle gizler. KDP display: none ve hidden değerlerini anar; Beuk, kuralın bu kullanımı kapsayıp kapsamadığından emin değil ve bunu doğruluyor; o zamana kadar bu bir uyarıdır ve kitabın hazır olup olmadığına karar vermez.`
- **ar** العربية: `يُخفي Beuk قائمة المعالم بسمة HTML hidden. تذكر KDP القيمتين display: none وhidden؛ لا يتأكد Beuk من أن القاعدة تشمل هذا الاستخدام، وهو يتحقق من ذلك؛ وحتى ذلك الحين يبقى تحذيرًا ولا يقرر ما إذا كان الكتاب جاهزًا.`
- **hi** हिन्दी: `Beuk अपनी लैंडमार्क सूची को HTML के hidden एट्रिब्यूट से छिपाता है। KDP display: none और hidden मानों का नाम लेता है; Beuk को पक्का नहीं है कि यह नियम इस उपयोग पर लागू होता है, और वह इसकी पुष्टि कर रहा है; तब तक यह एक चेतावनी है और यह तय नहीं करती कि किताब तैयार है या नहीं।`
- **mr** मराठी: `Beuk आपली लँडमार्क यादी HTML च्या hidden ॲट्रिब्यूटने लपवते. KDP display: none आणि hidden या मूल्यांचा उल्लेख करते; हा नियम या वापराला लागू होतो की नाही याची Beuk ला खात्री नाही, आणि तो याची खात्री करत आहे; तोपर्यंत ही एक सूचना आहे आणि पुस्तक तयार आहे की नाही हे ती ठरवत नाही.`
- **ja** 日本語: `Beuk はランドマークの一覧を HTML の hidden 属性で隠しています。KDP は display: none と hidden の値を挙げています。このルールがこの使い方に当てはまるか Beuk は確信がなく、確認中です。それまでは警告で、本の準備ができているかの判定には使いません。`
- **zh-Hans** 简体中文: `Beuk 用 HTML 的 hidden 属性隐藏其地标列表。KDP 提到了 display: none 和 hidden 值；Beuk 不确定该规则是否涵盖这种用法，正在确认；在此之前它只是警告，不决定书是否已准备好。`

### `store.ebk.note.position`

- **en** (source, Claude's): Beuk uses position to lay a chapter's backdrop picture behind its opening, not for alignment. Beuk isn't sure KDP's rule covers this use and is confirming it; until then it's a warning and doesn't decide whether the book is ready.
- **es** Español: `Beuk usa position para poner la imagen de fondo de un capítulo detrás de su apertura, no para alinear. Beuk no está seguro de que la regla de KDP cubra este uso y lo está confirmando; hasta entonces es un aviso y no decide si el libro está listo.`
- **fr** Français: `Beuk utilise position pour placer l’image de fond d’un chapitre derrière son ouverture, pas pour l’alignement. Beuk n’est pas sûr que la règle de KDP couvre cet usage et le fait confirmer ; d’ici là, c’est un avertissement qui ne décide pas si le livre est prêt.`
- **de** Deutsch: `Beuk nutzt position, um das Hintergrundbild eines Kapitels hinter seinen Anfang zu legen, nicht zur Ausrichtung. Beuk ist nicht sicher, ob die KDP-Regel diesen Gebrauch erfasst, und lässt es klären; bis dahin ist es eine Warnung und entscheidet nicht, ob das Buch bereit ist.`
- **it** Italiano: `Beuk usa position per mettere l'immagine di sfondo di un capitolo dietro la sua apertura, non per l'allineamento. Beuk non è sicuro che la regola di KDP copra questo uso e lo sta verificando; fino ad allora è un avviso e non decide se il libro è pronto.`
- **pt** Português: `O Beuk usa position para pôr a imagem de fundo de um capítulo atrás da sua abertura, não para alinhar. O Beuk não tem a certeza de que a regra da KDP abranja este uso e está a confirmá-lo; até lá é um aviso e não decide se o livro está pronto.`
- **nl** Nederlands: `Beuk gebruikt position om de achtergrondafbeelding van een hoofdstuk achter het begin te leggen, niet voor uitlijning. Beuk weet niet zeker of de KDP-regel dit gebruik dekt en laat het bevestigen; tot dan is het een waarschuwing en beslist het niet of het boek klaar is.`
- **pl** Polski: `Beuk używa position, aby umieścić obraz tła rozdziału za jego początkiem, a nie do wyrównania. Beuk nie ma pewności, czy reguła KDP obejmuje takie użycie, i to potwierdza; do tego czasu to ostrzeżenie, które nie rozstrzyga, czy książka jest gotowa.`
- **ru** Русский: `Beuk использует position, чтобы положить фоновое изображение главы под её начало, а не для выравнивания. Beuk не уверен, что правило KDP распространяется на такое использование, и уточняет это; до тех пор это предупреждение, и оно не решает, готова ли книга.`
- **tr** Türkçe: `Beuk, position'ı hizalama için değil, bir bölümün arka plan resmini açılışının arkasına yerleştirmek için kullanır. Beuk, KDP'nin kuralının bu kullanımı kapsayıp kapsamadığından emin değil ve bunu doğruluyor; o zamana kadar bu bir uyarıdır ve kitabın hazır olup olmadığına karar vermez.`
- **ar** العربية: `يستخدم Beuk الخاصية position لوضع صورة خلفية الفصل خلف افتتاحيته، لا للمحاذاة. لا يتأكد Beuk من أن قاعدة KDP تشمل هذا الاستخدام، وهو يتحقق من ذلك؛ وحتى ذلك الحين يبقى تحذيرًا ولا يقرر ما إذا كان الكتاب جاهزًا.`
- **hi** हिन्दी: `Beuk position का इस्तेमाल अध्याय की पृष्ठभूमि वाली तस्वीर को उसकी शुरुआत के पीछे रखने के लिए करता है, अलाइनमेंट के लिए नहीं। Beuk को पक्का नहीं है कि KDP का नियम इस उपयोग पर लागू होता है, और वह इसकी पुष्टि कर रहा है; तब तक यह एक चेतावनी है और यह तय नहीं करती कि किताब तैयार है या नहीं।`
- **mr** मराठी: `Beuk position चा वापर प्रकरणाचे पार्श्वभूमी चित्र त्याच्या सुरुवातीमागे ठेवण्यासाठी करते, मांडणी जुळवण्यासाठी नाही. KDP चा नियम या वापराला लागू होतो की नाही याची Beuk ला खात्री नाही, आणि तो याची खात्री करत आहे; तोपर्यंत ही एक सूचना आहे आणि पुस्तक तयार आहे की नाही हे ती ठरवत नाही.`
- **ja** 日本語: `Beuk は position を、配置の調整ではなく、章の背景画像を冒頭の後ろに敷くために使っています。KDP のルールがこの使い方に当てはまるか Beuk は確信がなく、確認中です。それまでは警告で、本の準備ができているかの判定には使いません。`
- **zh-Hans** 简体中文: `Beuk 使用 position 把章节的背景图片放在章节开头的后面，而不是用于对齐。Beuk 不确定 KDP 的规则是否涵盖这种用法，正在确认；在此之前它只是警告，不决定书是否已准备好。`

### `store.ebk.fix.beuk`

- **en** (source, Claude's): This comes from how Beuk builds the file, not from anything you wrote.
- **es** Español: `Esto viene de cómo Beuk prepara el archivo, no de nada que hayas escrito.`
- **fr** Français: `Cela vient de la façon dont Beuk prépare le fichier, pas de ce que vous avez écrit.`
- **de** Deutsch: `Das kommt daher, wie Beuk die Datei erstellt, nicht von etwas, das du geschrieben hast.`
- **it** Italiano: `Dipende da come Beuk prepara il file, non da qualcosa che hai scritto.`
- **pt** Português: `Isto vem da forma como o Beuk prepara o ficheiro, não de nada que tenha escrito.`
- **nl** Nederlands: `Dit komt door hoe Beuk het bestand maakt, niet door iets wat je schreef.`
- **pl** Polski: `To wynika ze sposobu, w jaki Beuk przygotowuje plik, a nie z niczego, co napisałeś.`
- **ru** Русский: `Это из-за того, как Beuk собирает файл, а не из-за того, что вы написали.`
- **tr** Türkçe: `Bu, sizin yazdığınız bir şeyden değil, Beuk'un dosyayı hazırlama biçiminden kaynaklanıyor.`
- **ar** العربية: `هذا ناتج عن طريقة إعداد Beuk للملف، لا عن شيء كتبتَه.`
- **hi** हिन्दी: `यह Beuk के फ़ाइल बनाने के तरीक़े से आता है, आपके लिखे किसी हिस्से से नहीं।`
- **mr** मराठी: `हे Beuk फाइल कशी बनवतो त्यामुळे आहे, तुम्ही लिहिलेल्या कशामुळे नाही.`
- **ja** 日本語: `これは Beuk のファイルの作り方によるもので、あなたが書いた内容によるものではありません。`
- **zh-Hans** 简体中文: `这来自 Beuk 生成文件的方式，而不是你写的任何内容。`

### `store.ebk.fix.addToc`

- **en** (source, Claude's): Add a Contents section to the book; Beuk then writes a Contents page of its own.
- **es** Español: `Añade una sección de Índice al libro; Beuk escribirá entonces una página de índice propia.`
- **fr** Français: `Ajoutez une section Table des matières au livre ; Beuk écrira alors sa propre page de table des matières.`
- **de** Deutsch: `Füge dem Buch einen Abschnitt Inhalt hinzu; dann schreibt Beuk eine eigene Inhaltsseite.`
- **it** Italiano: `Aggiungi al libro una sezione Indice; Beuk scriverà allora una sua pagina di indice.`
- **pt** Português: `Acrescente uma secção Índice ao livro; o Beuk escreve então uma página de índice própria.`
- **nl** Nederlands: `Voeg een sectie Inhoud toe aan het boek; Beuk schrijft dan een eigen inhoudspagina.`
- **pl** Polski: `Dodaj do książki sekcję Spis treści; wtedy Beuk napisze własną stronę spisu treści.`
- **ru** Русский: `Добавьте в книгу раздел «Содержание»; тогда Beuk напишет собственную страницу содержания.`
- **tr** Türkçe: `Kitaba bir İçindekiler bölümü ekleyin; Beuk o zaman kendi içindekiler sayfasını yazar.`
- **ar** العربية: `أضف إلى الكتاب قسم «المحتويات»؛ عندها يكتب Beuk صفحة محتويات خاصة به.`
- **hi** हिन्दी: `किताब में एक विषय-सूची सेक्शन जोड़ें; तब Beuk अपना अलग विषय-सूची पेज लिखेगा।`
- **mr** मराठी: `पुस्तकात अनुक्रमणिका विभाग जोडा; मग Beuk स्वतःचे अनुक्रमणिका पान लिहील.`
- **ja** 日本語: `本に「目次」セクションを追加してください。Beuk が独自の目次ページを書き出します。`
- **zh-Hans** 简体中文: `为书添加一个“目录”部分；Beuk 随后会写出自己的目录页。`

### `store.ebk.act.settings`

- **en** (source, Claude's): Open the book's settings
- **es** Español: `Abrir los ajustes del libro`
- **fr** Français: `Ouvrir les réglages du livre`
- **de** Deutsch: `Die Einstellungen des Buchs öffnen`
- **it** Italiano: `Apri le impostazioni del libro`
- **pt** Português: `Abrir as definições do livro`
- **nl** Nederlands: `De instellingen van het boek openen`
- **pl** Polski: `Otwórz ustawienia książki`
- **ru** Русский: `Открыть настройки книги`
- **tr** Türkçe: `Kitabın ayarlarını aç`
- **ar** العربية: `افتح إعدادات الكتاب`
- **hi** हिन्दी: `किताब की सेटिंग्स खोलें`
- **mr** मराठी: `पुस्तकाची सेटिंग्ज उघडा`
- **ja** 日本語: `本の設定を開く`
- **zh-Hans** 简体中文: `打开本书的设置`

### `store.ebk.fld.title`

- **en** (source, Claude's): title
- **es** Español: `título`
- **fr** Français: `titre`
- **de** Deutsch: `Titel`
- **it** Italiano: `titolo`
- **pt** Português: `título`
- **nl** Nederlands: `titel`
- **pl** Polski: `tytuł`
- **ru** Русский: `название`
- **tr** Türkçe: `başlık`
- **ar** العربية: `العنوان`
- **hi** हिन्दी: `शीर्षक`
- **mr** मराठी: `शीर्षक`
- **ja** 日本語: `タイトル`
- **zh-Hans** 简体中文: `书名`

### `store.ebk.fld.subtitle`

- **en** (source, Claude's): subtitle
- **es** Español: `subtítulo`
- **fr** Français: `sous-titre`
- **de** Deutsch: `Untertitel`
- **it** Italiano: `sottotitolo`
- **pt** Português: `subtítulo`
- **nl** Nederlands: `ondertitel`
- **pl** Polski: `podtytuł`
- **ru** Русский: `подзаголовок`
- **tr** Türkçe: `alt başlık`
- **ar** العربية: `العنوان الفرعي`
- **hi** हिन्दी: `उपशीर्षक`
- **mr** मराठी: `उपशीर्षक`
- **ja** 日本語: `サブタイトル`
- **zh-Hans** 简体中文: `副书名`

### `store.ebk.fld.author`

- **en** (source, Claude's): author
- **es** Español: `autor`
- **fr** Français: `auteur`
- **de** Deutsch: `Autor`
- **it** Italiano: `autore`
- **pt** Português: `autor`
- **nl** Nederlands: `auteur`
- **pl** Polski: `autor`
- **ru** Русский: `автор`
- **tr** Türkçe: `yazar`
- **ar** العربية: `المؤلف`
- **hi** हिन्दी: `लेखक`
- **mr** मराठी: `लेखक`
- **ja** 日本語: `著者`
- **zh-Hans** 简体中文: `作者`

### `store.ebk.n.previewer`

- **en** (source, Claude's): Kindle Previewer 4
- **es** Español: `Kindle Previewer 4`
- **fr** Français: `Kindle Previewer 4`
- **de** Deutsch: `Kindle Previewer 4`
- **it** Italiano: `Kindle Previewer 4`
- **pt** Português: `Kindle Previewer 4`
- **nl** Nederlands: `Kindle Previewer 4`
- **pl** Polski: `Kindle Previewer 4`
- **ru** Русский: `Kindle Previewer 4`
- **tr** Türkçe: `Kindle Previewer 4`
- **ar** العربية: `Kindle Previewer 4`
- **hi** हिन्दी: `Kindle Previewer 4`
- **mr** मराठी: `Kindle Previewer 4`
- **ja** 日本語: `Kindle Previewer 4`
- **zh-Hans** 简体中文: `Kindle Previewer 4`

### `store.ebk.f.kpNc`

- **en** (source, Claude's): Beuk can't run Kindle Previewer: Amazon makes it for Windows and macOS only. Download {file} (Export, Amazon KDP), open it in Kindle Previewer 4, and tick below once it shows no errors or warnings.
- **es** Español: `Beuk no puede ejecutar Kindle Previewer: Amazon solo lo ofrece para Windows y macOS. Descarga {file} (Exportar, Amazon KDP), ábrelo en Kindle Previewer 4 y marca abajo cuando no muestre errores ni avisos.`
- **fr** Français: `Beuk ne peut pas lancer Kindle Previewer : Amazon ne le propose que pour Windows et macOS. Téléchargez {file} (Exporter, Amazon KDP), ouvrez-le dans Kindle Previewer 4 et cochez ci-dessous quand il n’affiche ni erreur ni avertissement.`
- **de** Deutsch: `Beuk kann Kindle Previewer nicht ausführen: Amazon bietet es nur für Windows und macOS an. Lade {file} herunter (Exportieren, Amazon KDP), öffne die Datei in Kindle Previewer 4 und hake unten ab, sobald keine Fehler oder Warnungen erscheinen.`
- **it** Italiano: `Beuk non può avviare Kindle Previewer: Amazon lo offre solo per Windows e macOS. Scarica {file} (Esporta, Amazon KDP), aprilo in Kindle Previewer 4 e spunta qui sotto quando non mostra errori né avvisi.`
- **pt** Português: `O Beuk não consegue executar o Kindle Previewer: a Amazon só o disponibiliza para Windows e macOS. Descarregue {file} (Exportar, Amazon KDP), abra-o no Kindle Previewer 4 e marque abaixo quando não mostrar erros nem avisos.`
- **nl** Nederlands: `Beuk kan Kindle Previewer niet uitvoeren: Amazon maakt het alleen voor Windows en macOS. Download {file} (Exporteren, Amazon KDP), open het in Kindle Previewer 4 en vink hieronder aan zodra het geen fouten of waarschuwingen toont.`
- **pl** Polski: `Beuk nie może uruchomić Kindle Previewer: Amazon udostępnia go tylko dla Windows i macOS. Pobierz {file} (Eksport, Amazon KDP), otwórz go w Kindle Previewer 4 i zaznacz poniżej, gdy nie pokaże błędów ani ostrzeżeń.`
- **ru** Русский: `Beuk не может запустить Kindle Previewer: Amazon выпускает его только для Windows и macOS. Скачайте {file} (Экспорт, Amazon KDP), откройте его в Kindle Previewer 4 и отметьте ниже, когда он не покажет ни ошибок, ни предупреждений.`
- **tr** Türkçe: `Beuk, Kindle Previewer'ı çalıştıramaz: Amazon onu yalnızca Windows ve macOS için sunuyor. {file} dosyasını indirin (Dışa aktar, Amazon KDP), Kindle Previewer 4'te açın ve hata ya da uyarı göstermediğinde aşağıyı işaretleyin.`
- **ar** العربية: `لا يستطيع Beuk تشغيل Kindle Previewer: تتيحه Amazon لنظامَي Windows وmacOS فقط. نزّل {file} (تصدير، Amazon KDP)، وافتحه في Kindle Previewer 4، وضع علامة أدناه حين لا يعرض أخطاء ولا تحذيرات.`
- **hi** हिन्दी: `Beuk Kindle Previewer नहीं चला सकता: Amazon इसे सिर्फ़ Windows और macOS के लिए देता है। {file} डाउनलोड करें (एक्सपोर्ट, Amazon KDP), इसे Kindle Previewer 4 में खोलें, और जब कोई गड़बड़ी या चेतावनी न दिखे तो नीचे टिक करें।`
- **mr** मराठी: `Beuk Kindle Previewer चालवू शकत नाही: Amazon तो फक्त Windows आणि macOS साठी देतो. {file} डाउनलोड करा (एक्सपोर्ट, Amazon KDP), ती Kindle Previewer 4 मध्ये उघडा, आणि कोणतीही चूक किंवा इशारा दिसला नाही की खाली टिक करा.`
- **ja** 日本語: `Beuk は Kindle Previewer を実行できません。Amazon は Windows と macOS 向けにしか提供していません。{file} をダウンロードし（エクスポート、Amazon KDP）、Kindle Previewer 4 で開いて、エラーも警告も出なければ下にチェックを入れてください。`
- **zh-Hans** 简体中文: `Beuk 无法运行 Kindle Previewer：亚马逊只为 Windows 和 macOS 提供它。请下载 {file}（导出，Amazon KDP），在 Kindle Previewer 4 中打开，确认没有错误或警告后在下方勾选。`

### `store.ebk.f.kpOk`

- **en** (source, Claude's): You confirmed you opened {file} in Kindle Previewer 4 and it showed no errors or warnings.
- **es** Español: `Confirmaste que abriste {file} en Kindle Previewer 4 y no mostró errores ni avisos.`
- **fr** Français: `Vous avez confirmé avoir ouvert {file} dans Kindle Previewer 4 sans erreur ni avertissement.`
- **de** Deutsch: `Du hast bestätigt, dass du {file} in Kindle Previewer 4 geöffnet hast und keine Fehler oder Warnungen erschienen.`
- **it** Italiano: `Hai confermato di aver aperto {file} in Kindle Previewer 4 senza errori né avvisi.`
- **pt** Português: `Confirmou que abriu {file} no Kindle Previewer 4 e que não mostrou erros nem avisos.`
- **nl** Nederlands: `Je hebt bevestigd dat je {file} in Kindle Previewer 4 hebt geopend en dat het geen fouten of waarschuwingen toonde.`
- **pl** Polski: `Potwierdziłeś, że otworzyłeś {file} w Kindle Previewer 4 i nie pokazał błędów ani ostrzeżeń.`
- **ru** Русский: `Вы подтвердили, что открыли {file} в Kindle Previewer 4 и он не показал ни ошибок, ни предупреждений.`
- **tr** Türkçe: `{file} dosyasını Kindle Previewer 4'te açtığınızı ve hata ya da uyarı göstermediğini onayladınız.`
- **ar** العربية: `أكّدتَ أنك فتحت {file} في Kindle Previewer 4 ولم يعرض أخطاء ولا تحذيرات.`
- **hi** हिन्दी: `आपने पक्का किया कि आपने {file} को Kindle Previewer 4 में खोला और उसमें कोई गड़बड़ी या चेतावनी नहीं दिखी।`
- **mr** मराठी: `तुम्ही खात्री केली की तुम्ही {file} Kindle Previewer 4 मध्ये उघडली आणि त्यात कोणतीही चूक किंवा इशारा दिसला नाही.`
- **ja** 日本語: `{file} を Kindle Previewer 4 で開き、エラーも警告も出なかったことを確認済みとされました。`
- **zh-Hans** 简体中文: `你已确认在 Kindle Previewer 4 中打开了 {file}，且没有出现错误或警告。`

### `store.ebk.f.kpStale`

- **en** (source, Claude's): You ticked this for an earlier version of the book. The file has changed since: check {file} again, then tick again.
- **es** Español: `Marcaste esto para una versión anterior del libro. El archivo ha cambiado desde entonces: vuelve a revisar {file} y márcalo de nuevo.`
- **fr** Français: `Vous avez coché ceci pour une version antérieure du livre. Le fichier a changé depuis : revérifiez {file}, puis cochez de nouveau.`
- **de** Deutsch: `Du hast dies für eine frühere Fassung des Buchs abgehakt. Die Datei hat sich seitdem geändert: Prüfe {file} erneut und hake dann wieder ab.`
- **it** Italiano: `Hai spuntato questa riga per una versione precedente del libro. Il file è cambiato da allora: ricontrolla {file}, poi spunta di nuovo.`
- **pt** Português: `Marcou isto para uma versão anterior do livro. O ficheiro mudou desde então: verifique {file} outra vez e volte a marcar.`
- **nl** Nederlands: `Je hebt dit aangevinkt voor een eerdere versie van het boek. Het bestand is sindsdien veranderd: controleer {file} opnieuw en vink het dan weer aan.`
- **pl** Polski: `Zaznaczyłeś to dla wcześniejszej wersji książki. Plik się od tego czasu zmienił: sprawdź {file} ponownie i zaznacz jeszcze raz.`
- **ru** Русский: `Вы отметили это для более ранней версии книги. С тех пор файл изменился: проверьте {file} снова и отметьте ещё раз.`
- **tr** Türkçe: `Bunu kitabın önceki bir sürümü için işaretlediniz. Dosya o zamandan beri değişti: {file} dosyasını yeniden denetleyin, sonra yeniden işaretleyin.`
- **ar** العربية: `وضعتَ هذه العلامة لنسخة سابقة من الكتاب. تغيّر الملف منذ ذلك الحين: افحص {file} من جديد، ثم ضع العلامة مرة أخرى.`
- **hi** हिन्दी: `आपने यह किताब के पुराने संस्करण के लिए टिक किया था। तब से फ़ाइल बदल गई है: {file} को फिर से जाँचें, फिर दोबारा टिक करें।`
- **mr** मराठी: `तुम्ही हे पुस्तकाच्या आधीच्या आवृत्तीसाठी टिक केले होते. तेव्हापासून फाइल बदलली आहे: {file} पुन्हा तपासा, मग पुन्हा टिक करा.`
- **ja** 日本語: `このチェックは本の以前の版に対するものです。その後ファイルが変わりました。{file} をもう一度確認してから、改めてチェックを入れてください。`
- **zh-Hans** 简体中文: `你是为本书的早先版本勾选的。此后文件已经改变：请再次检查 {file}，然后重新勾选。`

### `store.ebk.kpAttest`

- **en** (source, Claude's): I opened it in Kindle Previewer 4; no errors
- **es** Español: `Lo abrí en Kindle Previewer 4; sin errores`
- **fr** Français: `Je l’ai ouvert dans Kindle Previewer 4 ; aucune erreur`
- **de** Deutsch: `Ich habe es in Kindle Previewer 4 geöffnet; keine Fehler`
- **it** Italiano: `L'ho aperto in Kindle Previewer 4; nessun errore`
- **pt** Português: `Abri-o no Kindle Previewer 4; sem erros`
- **nl** Nederlands: `Ik heb het geopend in Kindle Previewer 4; geen fouten`
- **pl** Polski: `Otworzyłem go w Kindle Previewer 4; bez błędów`
- **ru** Русский: `Я открыл его в Kindle Previewer 4; ошибок нет`
- **tr** Türkçe: `Kindle Previewer 4'te açtım; hata yok`
- **ar** العربية: `فتحته في Kindle Previewer 4؛ بلا أخطاء`
- **hi** हिन्दी: `मैंने इसे Kindle Previewer 4 में खोला; कोई गड़बड़ी नहीं`
- **mr** मराठी: `मी ती Kindle Previewer 4 मध्ये उघडली; कोणतीही चूक नाही`
- **ja** 日本語: `Kindle Previewer 4 で開きました。エラーなし`
- **zh-Hans** 简体中文: `我已在 Kindle Previewer 4 中打开；没有错误`

### `store.ebk.kpUndo`

- **en** (source, Claude's): Untick
- **es** Español: `Desmarcar`
- **fr** Français: `Décocher`
- **de** Deutsch: `Haken entfernen`
- **it** Italiano: `Togli la spunta`
- **pt** Português: `Desmarcar`
- **nl** Nederlands: `Uitvinken`
- **pl** Polski: `Odznacz`
- **ru** Русский: `Снять отметку`
- **tr** Türkçe: `İşareti kaldır`
- **ar** العربية: `أزل العلامة`
- **hi** हिन्दी: `टिक हटाएँ`
- **mr** मराठी: `टिक काढा`
- **ja** 日本語: `チェックを外す`
- **zh-Hans** 简体中文: `取消勾选`

### `store.ebk.n.epub`

- **en** (source, Claude's): EPUB file
- **es** Español: `Archivo EPUB`
- **fr** Français: `Fichier EPUB`
- **de** Deutsch: `EPUB-Datei`
- **it** Italiano: `File EPUB`
- **pt** Português: `Ficheiro EPUB`
- **nl** Nederlands: `EPUB-bestand`
- **pl** Polski: `Plik EPUB`
- **ru** Русский: `Файл EPUB`
- **tr** Türkçe: `EPUB dosyası`
- **ar** العربية: `ملف EPUB`
- **hi** हिन्दी: `EPUB फ़ाइल`
- **mr** मराठी: `EPUB फाइल`
- **ja** 日本語: `EPUB ファイル`
- **zh-Hans** 简体中文: `EPUB 文件`

### `store.ebk.n.mobi`

- **en** (source, Claude's): Fixed-layout MOBI
- **es** Español: `MOBI de diseño fijo`
- **fr** Français: `MOBI à mise en page fixe`
- **de** Deutsch: `MOBI mit festem Layout`
- **it** Italiano: `MOBI a layout fisso`
- **pt** Português: `MOBI de paginação fixa`
- **nl** Nederlands: `MOBI met vaste opmaak`
- **pl** Polski: `MOBI o stałym układzie`
- **ru** Русский: `MOBI с фиксированной вёрсткой`
- **tr** Türkçe: `Sabit düzenli MOBI`
- **ar** العربية: `MOBI بتخطيط ثابت`
- **hi** हिन्दी: `फ़िक्स्ड-लेआउट MOBI`
- **mr** मराठी: `फिक्स्ड-लेआउट MOBI`
- **ja** 日本語: `固定レイアウトの MOBI`
- **zh-Hans** 简体中文: `固定版式 MOBI`

### `store.ebk.n.size`

- **en** (source, Claude's): File size
- **es** Español: `Tamaño del archivo`
- **fr** Français: `Taille du fichier`
- **de** Deutsch: `Dateigröße`
- **it** Italiano: `Dimensione del file`
- **pt** Português: `Tamanho do ficheiro`
- **nl** Nederlands: `Bestandsgrootte`
- **pl** Polski: `Rozmiar pliku`
- **ru** Русский: `Размер файла`
- **tr** Türkçe: `Dosya boyutu`
- **ar** العربية: `حجم الملف`
- **hi** हिन्दी: `फ़ाइल का साइज़`
- **mr** मराठी: `फाइलचा आकार`
- **ja** 日本語: `ファイルサイズ`
- **zh-Hans** 简体中文: `文件大小`

### `store.ebk.n.av`

- **en** (source, Claude's): Audio and video
- **es** Español: `Audio y vídeo`
- **fr** Français: `Audio et vidéo`
- **de** Deutsch: `Audio und Video`
- **it** Italiano: `Audio e video`
- **pt** Português: `Áudio e vídeo`
- **nl** Nederlands: `Audio en video`
- **pl** Polski: `Dźwięk i wideo`
- **ru** Русский: `Аудио и видео`
- **tr** Türkçe: `Ses ve video`
- **ar** العربية: `الصوت والفيديو`
- **hi** हिन्दी: `ऑडियो और वीडियो`
- **mr** मराठी: `ऑडिओ आणि व्हिडिओ`
- **ja** 日本語: `音声と動画`
- **zh-Hans** 简体中文: `音频和视频`

### `store.ebk.n.htmlSize`

- **en** (source, Claude's): Size of each page file
- **es** Español: `Tamaño de cada archivo de página`
- **fr** Français: `Taille de chaque fichier de page`
- **de** Deutsch: `Größe jeder Seitendatei`
- **it** Italiano: `Dimensione di ogni file di pagina`
- **pt** Português: `Tamanho de cada ficheiro de página`
- **nl** Nederlands: `Grootte van elk paginabestand`
- **pl** Polski: `Rozmiar każdego pliku strony`
- **ru** Русский: `Размер каждого файла страниц`
- **tr** Türkçe: `Her sayfa dosyasının boyutu`
- **ar** العربية: `حجم كل ملف صفحات`
- **hi** हिन्दी: `हर पेज फ़ाइल का साइज़`
- **mr** मराठी: `प्रत्येक पान फाइलचा आकार`
- **ja** 日本語: `各ページファイルのサイズ`
- **zh-Hans** 简体中文: `每个页面文件的大小`

### `store.ebk.n.htmlCount`

- **en** (source, Claude's): Number of page files
- **es** Español: `Número de archivos de página`
- **fr** Français: `Nombre de fichiers de page`
- **de** Deutsch: `Anzahl der Seitendateien`
- **it** Italiano: `Numero di file di pagina`
- **pt** Português: `Número de ficheiros de página`
- **nl** Nederlands: `Aantal paginabestanden`
- **pl** Polski: `Liczba plików stron`
- **ru** Русский: `Число файлов страниц`
- **tr** Türkçe: `Sayfa dosyası sayısı`
- **ar** العربية: `عدد ملفات الصفحات`
- **hi** हिन्दी: `पेज फ़ाइलों की संख्या`
- **mr** मराठी: `पान फाइलींची संख्या`
- **ja** 日本語: `ページファイルの数`
- **zh-Hans** 简体中文: `页面文件数量`

### `store.ebk.n.scripts`

- **en** (source, Claude's): Scripts, forms and frames
- **es** Español: `Scripts, formularios y marcos`
- **fr** Français: `Scripts, formulaires et cadres`
- **de** Deutsch: `Skripte, Formulare und Frames`
- **it** Italiano: `Script, moduli e frame`
- **pt** Português: `Scripts, formulários e frames`
- **nl** Nederlands: `Scripts, formulieren en frames`
- **pl** Polski: `Skrypty, formularze i ramki`
- **ru** Русский: `Скрипты, формы и фреймы`
- **tr** Türkçe: `Betikler, formlar ve çerçeveler`
- **ar** العربية: `البرامج النصية والنماذج والإطارات`
- **hi** हिन्दी: `स्क्रिप्ट, फ़ॉर्म और फ़्रेम`
- **mr** मराठी: `स्क्रिप्ट, फॉर्म आणि फ्रेम`
- **ja** 日本語: `スクリプト、フォーム、フレーム`
- **zh-Hans** 简体中文: `脚本、表单和框架`

### `store.ebk.n.nestedP`

- **en** (source, Claude's): Paragraphs inside paragraphs
- **es** Español: `Párrafos dentro de párrafos`
- **fr** Français: `Paragraphes dans des paragraphes`
- **de** Deutsch: `Absätze in Absätzen`
- **it** Italiano: `Paragrafi dentro paragrafi`
- **pt** Português: `Parágrafos dentro de parágrafos`
- **nl** Nederlands: `Alinea’s in alinea’s`
- **pl** Polski: `Akapity w akapitach`
- **ru** Русский: `Абзацы внутри абзацев`
- **tr** Türkçe: `Paragraf içinde paragraf`
- **ar** العربية: `فقرات داخل فقرات`
- **hi** हिन्दी: `पैराग्राफ़ के अंदर पैराग्राफ़`
- **mr** मराठी: `परिच्छेदात परिच्छेद`
- **ja** 日本語: `段落の中の段落`
- **zh-Hans** 简体中文: `段落中嵌套段落`

### `store.ebk.n.sectionFiles`

- **en** (source, Claude's): One file per section
- **es** Español: `Un archivo por sección`
- **fr** Français: `Un fichier par section`
- **de** Deutsch: `Eine Datei pro Abschnitt`
- **it** Italiano: `Un file per sezione`
- **pt** Português: `Um ficheiro por secção`
- **nl** Nederlands: `Eén bestand per sectie`
- **pl** Polski: `Jeden plik na sekcję`
- **ru** Русский: `Один файл на раздел`
- **tr** Türkçe: `Her bölüme bir dosya`
- **ar** العربية: `ملف لكل قسم`
- **hi** हिन्दी: `हर सेक्शन की एक फ़ाइल`
- **mr** मराठी: `प्रत्येक विभागाची एक फाइल`
- **ja** 日本語: `セクションごとに1ファイル`
- **zh-Hans** 简体中文: `每个部分一个文件`

### `store.ebk.n.features`

- **en** (source, Claude's): Unsupported Kindle features
- **es** Español: `Funciones de Kindle no admitidas`
- **fr** Français: `Fonctions Kindle non prises en charge`
- **de** Deutsch: `Nicht unterstützte Kindle-Funktionen`
- **it** Italiano: `Funzioni Kindle non supportate`
- **pt** Português: `Funções do Kindle não suportadas`
- **nl** Nederlands: `Niet-ondersteunde Kindle-functies`
- **pl** Polski: `Nieobsługiwane funkcje Kindle`
- **ru** Русский: `Неподдерживаемые функции Kindle`
- **tr** Türkçe: `Desteklenmeyen Kindle özellikleri`
- **ar** العربية: `ميزات Kindle غير المدعومة`
- **hi** हिन्दी: `Kindle में न चलने वाली सुविधाएँ`
- **mr** मराठी: `Kindle मध्ये न चालणाऱ्या सुविधा`
- **ja** 日本語: `Kindle 非対応の機能`
- **zh-Hans** 简体中文: `Kindle 不支持的功能`

### `store.ebk.n.coverPage`

- **en** (source, Claude's): Cover page inside the book
- **es** Español: `Página de cubierta dentro del libro`
- **fr** Français: `Page de couverture dans le livre`
- **de** Deutsch: `Umschlagseite im Buch`
- **it** Italiano: `Pagina di copertina nel libro`
- **pt** Português: `Página de capa dentro do livro`
- **nl** Nederlands: `Omslagpagina in het boek`
- **pl** Polski: `Strona okładki w książce`
- **ru** Русский: `Страница обложки внутри книги`
- **tr** Türkçe: `Kitabın içindeki kapak sayfası`
- **ar** العربية: `صفحة غلاف داخل الكتاب`
- **hi** हिन्दी: `किताब के अंदर कवर पेज`
- **mr** मराठी: `पुस्तकाच्या आत मुखपृष्ठ पान`
- **ja** 日本語: `本の中のカバーページ`
- **zh-Hans** 简体中文: `书内的封面页`

### `store.ebk.n.layout`

- **en** (source, Claude's): Fixed layout
- **es** Español: `Diseño fijo`
- **fr** Français: `Mise en page fixe`
- **de** Deutsch: `Festes Layout`
- **it** Italiano: `Layout fisso`
- **pt** Português: `Paginação fixa`
- **nl** Nederlands: `Vaste opmaak`
- **pl** Polski: `Stały układ`
- **ru** Русский: `Фиксированная вёрстка`
- **tr** Türkçe: `Sabit düzen`
- **ar** العربية: `التخطيط الثابت`
- **hi** हिन्दी: `फ़िक्स्ड लेआउट`
- **mr** मराठी: `फिक्स्ड लेआउट`
- **ja** 日本語: `固定レイアウト`
- **zh-Hans** 简体中文: `固定版式`

### `store.ebk.n.coverPx`

- **en** (source, Claude's): Cover size
- **es** Español: `Tamaño de la cubierta`
- **fr** Français: `Taille de la couverture`
- **de** Deutsch: `Größe des Umschlags`
- **it** Italiano: `Dimensioni della copertina`
- **pt** Português: `Tamanho da capa`
- **nl** Nederlands: `Omslagformaat`
- **pl** Polski: `Rozmiar okładki`
- **ru** Русский: `Размер обложки`
- **tr** Türkçe: `Kapak boyutu`
- **ar** العربية: `مقاس الغلاف`
- **hi** हिन्दी: `कवर का साइज़`
- **mr** मराठी: `मुखपृष्ठाचा आकार`
- **ja** 日本語: `カバーのサイズ`
- **zh-Hans** 简体中文: `封面尺寸`

### `store.ebk.n.coverShown`

- **en** (source, Claude's): Cover shown on the store page
- **es** Español: `Cubierta visible en la página de la tienda`
- **fr** Français: `Couverture affichée sur la page de la boutique`
- **de** Deutsch: `Umschlag auf der Shopseite gezeigt`
- **it** Italiano: `Copertina mostrata nella pagina dello store`
- **pt** Português: `Capa mostrada na página da loja`
- **nl** Nederlands: `Omslag getoond op de winkelpagina`
- **pl** Polski: `Okładka widoczna na stronie sklepu`
- **ru** Русский: `Обложка на странице магазина`
- **tr** Türkçe: `Kapağın mağaza sayfasında gösterilmesi`
- **ar** العربية: `ظهور الغلاف في صفحة المتجر`
- **hi** हिन्दी: `स्टोर पेज पर कवर दिखना`
- **mr** मराठी: `स्टोअर पानावर मुखपृष्ठ दिसणे`
- **ja** 日本語: `ストアページでのカバー表示`
- **zh-Hans** 简体中文: `封面在商店页面显示`

### `store.ebk.n.coverMax`

- **en** (source, Claude's): Largest cover size
- **es** Español: `Tamaño máximo de la cubierta`
- **fr** Français: `Taille maximale de la couverture`
- **de** Deutsch: `Größte Umschlaggröße`
- **it** Italiano: `Dimensioni massime della copertina`
- **pt** Português: `Tamanho máximo da capa`
- **nl** Nederlands: `Grootste omslagformaat`
- **pl** Polski: `Największy rozmiar okładki`
- **ru** Русский: `Наибольший размер обложки`
- **tr** Türkçe: `En büyük kapak boyutu`
- **ar** العربية: `أكبر مقاس للغلاف`
- **hi** हिन्दी: `कवर का सबसे बड़ा साइज़`
- **mr** मराठी: `मुखपृष्ठाचा सर्वांत मोठा आकार`
- **ja** 日本語: `カバーの最大サイズ`
- **zh-Hans** 简体中文: `封面最大尺寸`

### `store.ebk.n.coverIdeal`

- **en** (source, Claude's): Ideal cover size
- **es** Español: `Tamaño ideal de la cubierta`
- **fr** Français: `Taille idéale de la couverture`
- **de** Deutsch: `Ideale Umschlaggröße`
- **it** Italiano: `Dimensioni ideali della copertina`
- **pt** Português: `Tamanho ideal da capa`
- **nl** Nederlands: `Ideaal omslagformaat`
- **pl** Polski: `Idealny rozmiar okładki`
- **ru** Русский: `Идеальный размер обложки`
- **tr** Türkçe: `İdeal kapak boyutu`
- **ar** العربية: `المقاس المثالي للغلاف`
- **hi** हिन्दी: `कवर का आदर्श साइज़`
- **mr** मराठी: `मुखपृष्ठाचा आदर्श आकार`
- **ja** 日本語: `カバーの理想サイズ`
- **zh-Hans** 简体中文: `封面理想尺寸`

### `store.ebk.n.coverRatio`

- **en** (source, Claude's): Cover shape
- **es** Español: `Forma de la cubierta`
- **fr** Français: `Forme de la couverture`
- **de** Deutsch: `Form des Umschlags`
- **it** Italiano: `Forma della copertina`
- **pt** Português: `Formato da capa`
- **nl** Nederlands: `Vorm van het omslag`
- **pl** Polski: `Kształt okładki`
- **ru** Русский: `Пропорции обложки`
- **tr** Türkçe: `Kapağın biçimi`
- **ar** العربية: `شكل الغلاف`
- **hi** हिन्दी: `कवर का आकार`
- **mr** मराठी: `मुखपृष्ठाचे प्रमाण`
- **ja** 日本語: `カバーの縦横比`
- **zh-Hans** 简体中文: `封面比例`

### `store.ebk.n.coverType`

- **en** (source, Claude's): Cover file type
- **es** Español: `Tipo de archivo de la cubierta`
- **fr** Français: `Type de fichier de la couverture`
- **de** Deutsch: `Dateityp des Umschlags`
- **it** Italiano: `Tipo di file della copertina`
- **pt** Português: `Tipo de ficheiro da capa`
- **nl** Nederlands: `Bestandstype van het omslag`
- **pl** Polski: `Typ pliku okładki`
- **ru** Русский: `Тип файла обложки`
- **tr** Türkçe: `Kapak dosya türü`
- **ar** العربية: `نوع ملف الغلاف`
- **hi** हिन्दी: `कवर फ़ाइल का प्रकार`
- **mr** मराठी: `मुखपृष्ठ फाइलचा प्रकार`
- **ja** 日本語: `カバーのファイル形式`
- **zh-Hans** 简体中文: `封面文件类型`

### `store.ebk.n.coverRgb`

- **en** (source, Claude's): Cover colour mode
- **es** Español: `Modo de color de la cubierta`
- **fr** Français: `Mode colorimétrique de la couverture`
- **de** Deutsch: `Farbmodus des Umschlags`
- **it** Italiano: `Modalità colore della copertina`
- **pt** Português: `Modo de cor da capa`
- **nl** Nederlands: `Kleurmodus van het omslag`
- **pl** Polski: `Tryb kolorów okładki`
- **ru** Русский: `Цветовой режим обложки`
- **tr** Türkçe: `Kapak renk modu`
- **ar** العربية: `نمط ألوان الغلاف`
- **hi** हिन्दी: `कवर का कलर मोड`
- **mr** मराठी: `मुखपृष्ठाचा कलर मोड`
- **ja** 日本語: `カバーのカラーモード`
- **zh-Hans** 简体中文: `封面颜色模式`

### `store.ebk.n.coverBytes`

- **en** (source, Claude's): Cover file size
- **es** Español: `Peso del archivo de la cubierta`
- **fr** Français: `Poids du fichier de couverture`
- **de** Deutsch: `Dateigröße des Umschlags`
- **it** Italiano: `Peso del file di copertina`
- **pt** Português: `Peso do ficheiro da capa`
- **nl** Nederlands: `Bestandsgrootte van het omslag`
- **pl** Polski: `Waga pliku okładki`
- **ru** Русский: `Вес файла обложки`
- **tr** Türkçe: `Kapak dosya boyutu`
- **ar** العربية: `حجم ملف الغلاف`
- **hi** हिन्दी: `कवर फ़ाइल का वज़न`
- **mr** मराठी: `मुखपृष्ठ फाइलचे वजन`
- **ja** 日本語: `カバーのファイル容量`
- **zh-Hans** 简体中文: `封面文件大小`

### `store.ebk.n.coverEdge`

- **en** (source, Claude's): Light cover edges
- **es** Español: `Bordes claros de la cubierta`
- **fr** Français: `Bords clairs de la couverture`
- **de** Deutsch: `Helle Umschlagränder`
- **it** Italiano: `Bordi chiari della copertina`
- **pt** Português: `Margens claras da capa`
- **nl** Nederlands: `Lichte omslagranden`
- **pl** Polski: `Jasne brzegi okładki`
- **ru** Русский: `Светлые края обложки`
- **tr** Türkçe: `Kapağın açık renkli kenarları`
- **ar** العربية: `حواف الغلاف الفاتحة`
- **hi** हिन्दी: `कवर के हल्के किनारे`
- **mr** मराठी: `मुखपृष्ठाच्या फिकट कडा`
- **ja** 日本語: `カバーの明るい縁`
- **zh-Hans** 简体中文: `封面浅色边缘`

### `store.ebk.n.coverText`

- **en** (source, Claude's): Title and author on the cover
- **es** Español: `Título y autor en la cubierta`
- **fr** Français: `Titre et auteur sur la couverture`
- **de** Deutsch: `Titel und Autor auf dem Umschlag`
- **it** Italiano: `Titolo e autore in copertina`
- **pt** Português: `Título e autor na capa`
- **nl** Nederlands: `Titel en auteur op het omslag`
- **pl** Polski: `Tytuł i autor na okładce`
- **ru** Русский: `Название и автор на обложке`
- **tr** Türkçe: `Kapakta başlık ve yazar`
- **ar** العربية: `العنوان والمؤلف على الغلاف`
- **hi** हिन्दी: `कवर पर शीर्षक और लेखक`
- **mr** मराठी: `मुखपृष्ठावर शीर्षक आणि लेखक`
- **ja** 日本語: `カバーのタイトルと著者`
- **zh-Hans** 简体中文: `封面上的书名和作者`

### `store.ebk.n.picFormat`

- **en** (source, Claude's): Picture formats
- **es** Español: `Formatos de imagen`
- **fr** Français: `Formats d’image`
- **de** Deutsch: `Bildformate`
- **it** Italiano: `Formati delle immagini`
- **pt** Português: `Formatos de imagem`
- **nl** Nederlands: `Afbeeldingsformaten`
- **pl** Polski: `Formaty obrazów`
- **ru** Русский: `Форматы изображений`
- **tr** Türkçe: `Resim biçimleri`
- **ar** العربية: `صيغ الصور`
- **hi** हिन्दी: `तस्वीरों के फ़ॉर्मैट`
- **mr** मराठी: `चित्रांचे फॉरमॅट`
- **ja** 日本語: `画像の形式`
- **zh-Hans** 简体中文: `图片格式`

### `store.ebk.n.picData`

- **en** (source, Claude's): Pictures written into the text
- **es** Español: `Imágenes escritas dentro del texto`
- **fr** Français: `Images écrites dans le texte`
- **de** Deutsch: `In den Text geschriebene Bilder`
- **it** Italiano: `Immagini scritte nel testo`
- **pt** Português: `Imagens escritas dentro do texto`
- **nl** Nederlands: `Afbeeldingen in de tekst geschreven`
- **pl** Polski: `Obrazy zapisane w tekście`
- **ru** Русский: `Изображения, записанные в текст`
- **tr** Türkçe: `Metnin içine yazılmış resimler`
- **ar** العربية: `صور مكتوبة داخل النص`
- **hi** हिन्दी: `टेक्स्ट में लिखी तस्वीरें`
- **mr** मराठी: `मजकुरात लिहिलेली चित्रे`
- **ja** 日本語: `本文に埋め込まれた画像`
- **zh-Hans** 简体中文: `写入正文的图片`

### `store.ebk.n.picColour`

- **en** (source, Claude's): Picture colour mode
- **es** Español: `Modo de color de las imágenes`
- **fr** Français: `Mode colorimétrique des images`
- **de** Deutsch: `Farbmodus der Bilder`
- **it** Italiano: `Modalità colore delle immagini`
- **pt** Português: `Modo de cor das imagens`
- **nl** Nederlands: `Kleurmodus van de afbeeldingen`
- **pl** Polski: `Tryb kolorów obrazów`
- **ru** Русский: `Цветовой режим изображений`
- **tr** Türkçe: `Resimlerin renk modu`
- **ar** العربية: `نمط ألوان الصور`
- **hi** हिन्दी: `तस्वीरों का कलर मोड`
- **mr** मराठी: `चित्रांचा कलर मोड`
- **ja** 日本語: `画像のカラーモード`
- **zh-Hans** 简体中文: `图片颜色模式`

### `store.ebk.n.picRes`

- **en** (source, Claude's): Picture resolution
- **es** Español: `Resolución de las imágenes`
- **fr** Français: `Résolution des images`
- **de** Deutsch: `Bildauflösung`
- **it** Italiano: `Risoluzione delle immagini`
- **pt** Português: `Resolução das imagens`
- **nl** Nederlands: `Resolutie van de afbeeldingen`
- **pl** Polski: `Rozdzielczość obrazów`
- **ru** Русский: `Разрешение изображений`
- **tr** Türkçe: `Resim çözünürlüğü`
- **ar** العربية: `دقة الصور`
- **hi** हिन्दी: `तस्वीरों का रेज़ोल्यूशन`
- **mr** मराठी: `चित्रांचे रेझोल्यूशन`
- **ja** 日本語: `画像の解像度`
- **zh-Hans** 简体中文: `图片分辨率`

### `store.ebk.n.picFull`

- **en** (source, Claude's): Full-page pictures at 300 ppi
- **es** Español: `Imágenes a página completa a 300 ppp`
- **fr** Français: `Images pleine page à 300 ppp`
- **de** Deutsch: `Ganzseitige Bilder mit 300 ppi`
- **it** Italiano: `Immagini a piena pagina a 300 ppi`
- **pt** Português: `Imagens de página inteira a 300 ppp`
- **nl** Nederlands: `Paginavullende afbeeldingen op 300 ppi`
- **pl** Polski: `Obrazy całostronicowe w 300 ppi`
- **ru** Русский: `Полностраничные изображения при 300 ppi`
- **tr** Türkçe: `300 ppi'de tam sayfa resimler`
- **ar** العربية: `الصور بملء الصفحة بدقة 300 ppi`
- **hi** हिन्दी: `300 ppi पर पूरे पेज की तस्वीरें`
- **mr** मराठी: `300 ppi वर पूर्ण पानाची चित्रे`
- **ja** 日本語: `300 ppi での全面画像`
- **zh-Hans** 简体中文: `300 ppi 下的整页图片`

### `store.ebk.n.picSmall`

- **en** (source, Claude's): Small photos
- **es** Español: `Fotos pequeñas`
- **fr** Français: `Petites photos`
- **de** Deutsch: `Kleine Fotos`
- **it** Italiano: `Foto piccole`
- **pt** Português: `Fotografias pequenas`
- **nl** Nederlands: `Kleine foto’s`
- **pl** Polski: `Małe zdjęcia`
- **ru** Русский: `Маленькие фотографии`
- **tr** Türkçe: `Küçük fotoğraflar`
- **ar** العربية: `صور فوتوغرافية صغيرة`
- **hi** हिन्दी: `छोटी फ़ोटो`
- **mr** मराठी: `लहान फोटो`
- **ja** 日本語: `小さな写真`
- **zh-Hans** 简体中文: `小照片`

### `store.ebk.n.altLen`

- **en** (source, Claude's): Length of picture descriptions
- **es** Español: `Longitud de las descripciones de imagen`
- **fr** Français: `Longueur des descriptions d’image`
- **de** Deutsch: `Länge der Bildbeschreibungen`
- **it** Italiano: `Lunghezza delle descrizioni delle immagini`
- **pt** Português: `Comprimento das descrições de imagem`
- **nl** Nederlands: `Lengte van afbeeldingsbeschrijvingen`
- **pl** Polski: `Długość opisów obrazów`
- **ru** Русский: `Длина описаний изображений`
- **tr** Türkçe: `Resim açıklamalarının uzunluğu`
- **ar** العربية: `طول أوصاف الصور`
- **hi** हिन्दी: `तस्वीरों के विवरण की लंबाई`
- **mr** मराठी: `चित्रांच्या वर्णनांची लांबी`
- **ja** 日本語: `画像の説明の長さ`
- **zh-Hans** 简体中文: `图片描述的长度`

### `store.ebk.n.logicalToc`

- **en** (source, Claude's): Navigation table of contents
- **es** Español: `Índice de navegación`
- **fr** Français: `Table des matières de navigation`
- **de** Deutsch: `Navigations-Inhaltsverzeichnis`
- **it** Italiano: `Indice di navigazione`
- **pt** Português: `Índice de navegação`
- **nl** Nederlands: `Navigatie-inhoudsopgave`
- **pl** Polski: `Nawigacyjny spis treści`
- **ru** Русский: `Навигационное оглавление`
- **tr** Türkçe: `Gezinme içindekiler tablosu`
- **ar** العربية: `جدول محتويات التنقل`
- **hi** हिन्दी: `नेविगेशन विषय-सूची`
- **mr** मराठी: `नेव्हिगेशन अनुक्रमणिका`
- **ja** 日本語: `ナビゲーション目次`
- **zh-Hans** 简体中文: `导航目录`

### `store.ebk.n.ncx`

- **en** (source, Claude's): NCX table of contents
- **es** Español: `Índice NCX`
- **fr** Français: `Table des matières NCX`
- **de** Deutsch: `NCX-Inhaltsverzeichnis`
- **it** Italiano: `Indice NCX`
- **pt** Português: `Índice NCX`
- **nl** Nederlands: `NCX-inhoudsopgave`
- **pl** Polski: `Spis treści NCX`
- **ru** Русский: `Оглавление NCX`
- **tr** Türkçe: `NCX içindekiler tablosu`
- **ar** العربية: `جدول محتويات NCX`
- **hi** हिन्दी: `NCX विषय-सूची`
- **mr** मराठी: `NCX अनुक्रमणिका`
- **ja** 日本語: `NCX 目次`
- **zh-Hans** 简体中文: `NCX 目录`

### `store.ebk.n.tocDepth`

- **en** (source, Claude's): Contents nesting
- **es** Español: `Niveles del índice`
- **fr** Français: `Niveaux de la table des matières`
- **de** Deutsch: `Ebenen des Inhaltsverzeichnisses`
- **it** Italiano: `Livelli dell'indice`
- **pt** Português: `Níveis do índice`
- **nl** Nederlands: `Niveaus van de inhoudsopgave`
- **pl** Polski: `Poziomy spisu treści`
- **ru** Русский: `Уровни оглавления`
- **tr** Türkçe: `İçindekiler düzeyleri`
- **ar** العربية: `مستويات جدول المحتويات`
- **hi** हिन्दी: `विषय-सूची के स्तर`
- **mr** मराठी: `अनुक्रमणिकेचे स्तर`
- **ja** 日本語: `目次の階層`
- **zh-Hans** 简体中文: `目录层级`

### `store.ebk.n.htmlToc`

- **en** (source, Claude's): Contents page
- **es** Español: `Página de índice`
- **fr** Français: `Page de table des matières`
- **de** Deutsch: `Inhaltsseite`
- **it** Italiano: `Pagina dell'indice`
- **pt** Português: `Página de índice`
- **nl** Nederlands: `Inhoudspagina`
- **pl** Polski: `Strona spisu treści`
- **ru** Русский: `Страница содержания`
- **tr** Türkçe: `İçindekiler sayfası`
- **ar** العربية: `صفحة المحتويات`
- **hi** हिन्दी: `विषय-सूची पेज`
- **mr** मराठी: `अनुक्रमणिका पान`
- **ja** 日本語: `目次ページ`
- **zh-Hans** 简体中文: `目录页`

### `store.ebk.n.tocFront`

- **en** (source, Claude's): Contents page near the start
- **es** Español: `Página de índice cerca del principio`
- **fr** Français: `Table des matières près du début`
- **de** Deutsch: `Inhaltsseite nahe am Anfang`
- **it** Italiano: `Indice vicino all'inizio`
- **pt** Português: `Página de índice perto do início`
- **nl** Nederlands: `Inhoudspagina vooraan`
- **pl** Polski: `Spis treści blisko początku`
- **ru** Русский: `Содержание ближе к началу`
- **tr** Türkçe: `Başa yakın içindekiler sayfası`
- **ar** العربية: `صفحة المحتويات قرب البداية`
- **hi** हिन्दी: `शुरुआत के पास विषय-सूची पेज`
- **mr** मराठी: `सुरुवातीजवळ अनुक्रमणिका पान`
- **ja** 日本語: `冒頭近くの目次ページ`
- **zh-Hans** 简体中文: `靠近开头的目录页`

### `store.ebk.n.tocEntries`

- **en** (source, Claude's): Contents entries
- **es** Español: `Entradas del índice`
- **fr** Français: `Entrées de la table des matières`
- **de** Deutsch: `Einträge im Inhalt`
- **it** Italiano: `Voci dell'indice`
- **pt** Português: `Entradas do índice`
- **nl** Nederlands: `Items in de inhoud`
- **pl** Polski: `Pozycje spisu treści`
- **ru** Русский: `Пункты содержания`
- **tr** Türkçe: `İçindekiler girdileri`
- **ar** العربية: `مداخل المحتويات`
- **hi** हिन्दी: `विषय-सूची की प्रविष्टियाँ`
- **mr** मराठी: `अनुक्रमणिकेतील नोंदी`
- **ja** 日本語: `目次の項目`
- **zh-Hans** 简体中文: `目录条目`

### `store.ebk.n.tocSeparate`

- **en** (source, Claude's): Navigation kept apart from the Contents page
- **es** Español: `Navegación separada de la página de índice`
- **fr** Français: `Navigation séparée de la page de table des matières`
- **de** Deutsch: `Navigation getrennt von der Inhaltsseite`
- **it** Italiano: `Navigazione separata dalla pagina dell'indice`
- **pt** Português: `Navegação separada da página de índice`
- **nl** Nederlands: `Navigatie apart van de inhoudspagina`
- **pl** Polski: `Nawigacja oddzielona od strony spisu treści`
- **ru** Русский: `Навигация отдельно от страницы содержания`
- **tr** Türkçe: `Gezinmenin içindekiler sayfasından ayrı tutulması`
- **ar** العربية: `التنقل منفصل عن صفحة المحتويات`
- **hi** हिन्दी: `नेविगेशन विषय-सूची पेज से अलग`
- **mr** मराठी: `नेव्हिगेशन अनुक्रमणिका पानापासून वेगळे`
- **ja** 日本語: `目次ページと分けたナビゲーション`
- **zh-Hans** 简体中文: `导航与目录页分开`

### `store.ebk.n.tocHidden`

- **en** (source, Claude's): Hidden parts of the Contents page
- **es** Español: `Partes ocultas de la página de índice`
- **fr** Français: `Parties masquées de la page de table des matières`
- **de** Deutsch: `Verborgene Teile der Inhaltsseite`
- **it** Italiano: `Parti nascoste della pagina dell'indice`
- **pt** Português: `Partes ocultas da página de índice`
- **nl** Nederlands: `Verborgen delen van de inhoudspagina`
- **pl** Polski: `Ukryte części strony spisu treści`
- **ru** Русский: `Скрытые части страницы содержания`
- **tr** Türkçe: `İçindekiler sayfasının gizli bölümleri`
- **ar** العربية: `أجزاء مخفية من صفحة المحتويات`
- **hi** हिन्दी: `विषय-सूची पेज के छिपे हिस्से`
- **mr** मराठी: `अनुक्रमणिका पानाचे लपवलेले भाग`
- **ja** 日本語: `目次ページの非表示部分`
- **zh-Hans** 简体中文: `目录页中被隐藏的部分`

### `store.ebk.n.navName`

- **en** (source, Claude's): Navigation file name
- **es** Español: `Nombre del archivo de navegación`
- **fr** Français: `Nom du fichier de navigation`
- **de** Deutsch: `Name der Navigationsdatei`
- **it** Italiano: `Nome del file di navigazione`
- **pt** Português: `Nome do ficheiro de navegação`
- **nl** Nederlands: `Naam van het navigatiebestand`
- **pl** Polski: `Nazwa pliku nawigacji`
- **ru** Русский: `Имя файла навигации`
- **tr** Türkçe: `Gezinme dosyasının adı`
- **ar** العربية: `اسم ملف التنقل`
- **hi** हिन्दी: `नेविगेशन फ़ाइल का नाम`
- **mr** मराठी: `नेव्हिगेशन फाइलचे नाव`
- **ja** 日本語: `ナビゲーションファイルの名前`
- **zh-Hans** 简体中文: `导航文件名`

### `store.ebk.n.bodyDefaults`

- **en** (source, Claude's): Body text size and line height
- **es** Español: `Tamaño e interlineado del texto principal`
- **fr** Français: `Taille et interligne du texte courant`
- **de** Deutsch: `Größe und Zeilenabstand des Fließtexts`
- **it** Italiano: `Corpo e interlinea del testo`
- **pt** Português: `Tamanho e entrelinha do texto principal`
- **nl** Nederlands: `Grootte en regelafstand van de lopende tekst`
- **pl** Polski: `Rozmiar i interlinia tekstu głównego`
- **ru** Русский: `Кегль и интерлиньяж основного текста`
- **tr** Türkçe: `Gövde metninin boyutu ve satır aralığı`
- **ar** العربية: `حجم النص الأساسي وتباعد أسطره`
- **hi** हिन्दी: `मुख्य टेक्स्ट का साइज़ और लाइन-स्पेसिंग`
- **mr** मराठी: `मुख्य मजकुराचा आकार आणि ओळींमधले अंतर`
- **ja** 日本語: `本文の文字サイズと行間`
- **zh-Hans** 简体中文: `正文字号和行距`

### `store.ebk.n.bodyColour`

- **en** (source, Claude's): Body text colour
- **es** Español: `Color del texto principal`
- **fr** Français: `Couleur du texte courant`
- **de** Deutsch: `Farbe des Fließtexts`
- **it** Italiano: `Colore del testo`
- **pt** Português: `Cor do texto principal`
- **nl** Nederlands: `Kleur van de lopende tekst`
- **pl** Polski: `Kolor tekstu głównego`
- **ru** Русский: `Цвет основного текста`
- **tr** Türkçe: `Gövde metninin rengi`
- **ar** العربية: `لون النص الأساسي`
- **hi** हिन्दी: `मुख्य टेक्स्ट का रंग`
- **mr** मराठी: `मुख्य मजकुराचा रंग`
- **ja** 日本語: `本文の文字色`
- **zh-Hans** 简体中文: `正文颜色`

### `store.ebk.n.greys`

- **en** (source, Claude's): Grey text
- **es** Español: `Texto gris`
- **fr** Français: `Texte gris`
- **de** Deutsch: `Grauer Text`
- **it** Italiano: `Testo grigio`
- **pt** Português: `Texto cinzento`
- **nl** Nederlands: `Grijze tekst`
- **pl** Polski: `Szary tekst`
- **ru** Русский: `Серый текст`
- **tr** Türkçe: `Gri metin`
- **ar** العربية: `النص الرمادي`
- **hi** हिन्दी: `धूसर टेक्स्ट`
- **mr** मराठी: `करडा मजकूर`
- **ja** 日本語: `グレーの文字`
- **zh-Hans** 简体中文: `灰色文字`

### `store.ebk.n.align`

- **en** (source, Claude's): Text alignment
- **es** Español: `Alineación del texto`
- **fr** Français: `Alignement du texte`
- **de** Deutsch: `Textausrichtung`
- **it** Italiano: `Allineamento del testo`
- **pt** Português: `Alinhamento do texto`
- **nl** Nederlands: `Tekstuitlijning`
- **pl** Polski: `Wyrównanie tekstu`
- **ru** Русский: `Выравнивание текста`
- **tr** Türkçe: `Metin hizalaması`
- **ar** العربية: `محاذاة النص`
- **hi** हिन्दी: `टेक्स्ट का अलाइनमेंट`
- **mr** मराठी: `मजकुराची मांडणी`
- **ja** 日本語: `文字揃え`
- **zh-Hans** 简体中文: `文字对齐`

### `store.ebk.n.units`

- **en** (source, Claude's): Fixed sizes and side margins
- **es** Español: `Tamaños fijos y márgenes laterales`
- **fr** Français: `Tailles fixes et marges latérales`
- **de** Deutsch: `Feste Größen und seitliche Ränder`
- **it** Italiano: `Misure fisse e margini laterali`
- **pt** Português: `Tamanhos fixos e margens laterais`
- **nl** Nederlands: `Vaste maten en zijmarges`
- **pl** Polski: `Stałe rozmiary i marginesy boczne`
- **ru** Русский: `Фиксированные размеры и боковые поля`
- **tr** Türkçe: `Sabit boyutlar ve yan kenar boşlukları`
- **ar** العربية: `المقاسات الثابتة والهوامش الجانبية`
- **hi** हिन्दी: `तय साइज़ और बगल के हाशिए`
- **mr** मराठी: `ठरावीक आकार आणि बाजूचे समास`
- **ja** 日本語: `固定サイズと左右の余白`
- **zh-Hans** 简体中文: `固定尺寸和左右边距`

### `store.ebk.n.negative`

- **en** (source, Claude's): Negative values
- **es** Español: `Valores negativos`
- **fr** Français: `Valeurs négatives`
- **de** Deutsch: `Negative Werte`
- **it** Italiano: `Valori negativi`
- **pt** Português: `Valores negativos`
- **nl** Nederlands: `Negatieve waarden`
- **pl** Polski: `Wartości ujemne`
- **ru** Русский: `Отрицательные значения`
- **tr** Türkçe: `Negatif değerler`
- **ar** العربية: `القيم السالبة`
- **hi** हिन्दी: `ऋणात्मक मान`
- **mr** मराठी: `ऋण मूल्ये`
- **ja** 日本語: `負の値`
- **zh-Hans** 简体中文: `负值`

### `store.ebk.n.position`

- **en** (source, Claude's): Positioning and columns
- **es** Español: `Posicionamiento y columnas`
- **fr** Français: `Positionnement et colonnes`
- **de** Deutsch: `Positionierung und Spalten`
- **it** Italiano: `Posizionamento e colonne`
- **pt** Português: `Posicionamento e colunas`
- **nl** Nederlands: `Positionering en kolommen`
- **pl** Polski: `Pozycjonowanie i kolumny`
- **ru** Русский: `Позиционирование и колонки`
- **tr** Türkçe: `Konumlandırma ve sütunlar`
- **ar** العربية: `تحديد المواضع والأعمدة`
- **hi** हिन्दी: `पोज़िशनिंग और कॉलम`
- **mr** मराठी: `पोझिशनिंग आणि स्तंभ`
- **ja** 日本語: `位置指定と段組み`
- **zh-Hans** 简体中文: `定位和分栏`

### `store.ebk.n.gradient`

- **en** (source, Claude's): Gradient backgrounds
- **es** Español: `Fondos con degradado`
- **fr** Français: `Fonds en dégradé`
- **de** Deutsch: `Hintergründe mit Verlauf`
- **it** Italiano: `Sfondi sfumati`
- **pt** Português: `Fundos em degradê`
- **nl** Nederlands: `Achtergronden met verloop`
- **pl** Polski: `Tła z gradientem`
- **ru** Русский: `Фоны с градиентом`
- **tr** Türkçe: `Geçişli arka planlar`
- **ar** العربية: `خلفيات متدرجة`
- **hi** हिन्दी: `ग्रेडिएंट पृष्ठभूमि`
- **mr** मराठी: `ग्रेडियंट पार्श्वभूमी`
- **ja** 日本語: `グラデーションの背景`
- **zh-Hans** 简体中文: `渐变背景`

### `store.ebk.n.cssUnsupported`

- **en** (source, Claude's): Styles Kindle doesn't support
- **es** Español: `Estilos que Kindle no admite`
- **fr** Français: `Styles que Kindle ne prend pas en charge`
- **de** Deutsch: `Stile, die Kindle nicht unterstützt`
- **it** Italiano: `Stili che Kindle non supporta`
- **pt** Português: `Estilos que o Kindle não suporta`
- **nl** Nederlands: `Stijlen die Kindle niet ondersteunt`
- **pl** Polski: `Style, których Kindle nie obsługuje`
- **ru** Русский: `Стили, которые Kindle не поддерживает`
- **tr** Türkçe: `Kindle'ın desteklemediği stiller`
- **ar** العربية: `أنماط لا يدعمها Kindle`
- **hi** हिन्दी: `Kindle में न चलने वाली स्टाइल`
- **mr** मराठी: `Kindle मध्ये न चालणाऱ्या स्टाइल`
- **ja** 日本語: `Kindle 非対応のスタイル`
- **zh-Hans** 简体中文: `Kindle 不支持的样式`

### `store.ebk.n.fonts`

- **en** (source, Claude's): Embedded fonts
- **es** Español: `Fuentes incrustadas`
- **fr** Français: `Polices incorporées`
- **de** Deutsch: `Eingebettete Schriften`
- **it** Italiano: `Font incorporati`
- **pt** Português: `Tipos de letra incorporados`
- **nl** Nederlands: `Ingesloten lettertypen`
- **pl** Polski: `Osadzone fonty`
- **ru** Русский: `Встроенные шрифты`
- **tr** Türkçe: `Gömülü yazı tipleri`
- **ar** العربية: `الخطوط المضمّنة`
- **hi** हिन्दी: `एम्बेड किए फ़ॉन्ट`
- **mr** मराठी: `एम्बेड केलेले फॉन्ट`
- **ja** 日本語: `埋め込みフォント`
- **zh-Hans** 简体中文: `嵌入字体`

### `store.ebk.n.bodyStyle`

- **en** (source, Claude's): Body text bold, italic, underlined or linked
- **es** Español: `Texto principal en negrita, cursiva, subrayado o enlazado`
- **fr** Français: `Texte courant en gras, italique, souligné ou en lien`
- **de** Deutsch: `Fließtext fett, kursiv, unterstrichen oder verlinkt`
- **it** Italiano: `Testo in grassetto, corsivo, sottolineato o con link`
- **pt** Português: `Texto principal a negrito, itálico, sublinhado ou em ligação`
- **nl** Nederlands: `Lopende tekst vet, cursief, onderstreept of gelinkt`
- **pl** Polski: `Tekst główny pogrubiony, kursywą, podkreślony lub jako link`
- **ru** Русский: `Основной текст жирным, курсивом, подчёркнутый или ссылкой`
- **tr** Türkçe: `Kalın, italik, altı çizili ya da bağlantılı gövde metni`
- **ar** العربية: `نص أساسي عريض أو مائل أو مسطّر أو رابط`
- **hi** हिन्दी: `बोल्ड, इटैलिक, रेखांकित या लिंक वाला मुख्य टेक्स्ट`
- **mr** मराठी: `ठळक, तिरका, अधोरेखित किंवा लिंक असलेला मुख्य मजकूर`
- **ja** 日本語: `太字・斜体・下線・リンクの本文`
- **zh-Hans** 简体中文: `加粗、斜体、下划线或链接的正文`

### `store.ebk.n.pageNums`

- **en** (source, Claude's): Page numbers in the text
- **es** Español: `Números de página en el texto`
- **fr** Français: `Numéros de page dans le texte`
- **de** Deutsch: `Seitenzahlen im Text`
- **it** Italiano: `Numeri di pagina nel testo`
- **pt** Português: `Números de página no texto`
- **nl** Nederlands: `Paginanummers in de tekst`
- **pl** Polski: `Numery stron w tekście`
- **ru** Русский: `Номера страниц в тексте`
- **tr** Türkçe: `Metindeki sayfa numaraları`
- **ar** العربية: `أرقام صفحات داخل النص`
- **hi** हिन्दी: `टेक्स्ट में पेज नंबर`
- **mr** मराठी: `मजकुरात पान क्रमांक`
- **ja** 日本語: `本文中のページ番号`
- **zh-Hans** 简体中文: `正文中的页码`

### `store.ebk.n.dupes`

- **en** (source, Claude's): Repeated text
- **es** Español: `Texto repetido`
- **fr** Français: `Texte répété`
- **de** Deutsch: `Wiederholter Text`
- **it** Italiano: `Testo ripetuto`
- **pt** Português: `Texto repetido`
- **nl** Nederlands: `Herhaalde tekst`
- **pl** Polski: `Powtórzony tekst`
- **ru** Русский: `Повторяющийся текст`
- **tr** Türkçe: `Yinelenen metin`
- **ar** العربية: `نص مكرر`
- **hi** हिन्दी: `दोहराया गया टेक्स्ट`
- **mr** मराठी: `पुन्हा आलेला मजकूर`
- **ja** 日本語: `繰り返されたテキスト`
- **zh-Hans** 简体中文: `重复的文字`

### `store.ebk.n.stray`

- **en** (source, Claude's): Stray characters
- **es** Español: `Caracteres sueltos`
- **fr** Français: `Caractères parasites`
- **de** Deutsch: `Störende Zeichen`
- **it** Italiano: `Caratteri spuri`
- **pt** Português: `Caracteres soltos`
- **nl** Nederlands: `Losse tekens`
- **pl** Polski: `Zbędne znaki`
- **ru** Русский: `Лишние символы`
- **tr** Türkçe: `Fazladan karakterler`
- **ar** العربية: `محارف شاردة`
- **hi** हिन्दी: `भटके अक्षर`
- **mr** मराठी: `भरकटलेली अक्षरे`
- **ja** 日本語: `紛れ込んだ文字`
- **zh-Hans** 简体中文: `多余字符`

### `store.ebk.n.blankLines`

- **en** (source, Claude's): Blank lines as page breaks
- **es** Español: `Líneas en blanco como saltos de página`
- **fr** Français: `Lignes vides en guise de saut de page`
- **de** Deutsch: `Leerzeilen als Seitenumbruch`
- **it** Italiano: `Righe vuote come interruzioni di pagina`
- **pt** Português: `Linhas em branco como quebras de página`
- **nl** Nederlands: `Lege regels als pagina-einde`
- **pl** Polski: `Puste wiersze jako podział strony`
- **ru** Русский: `Пустые строки вместо разрыва страницы`
- **tr** Türkçe: `Sayfa sonu yerine boş satırlar`
- **ar** العربية: `أسطر فارغة بدل فواصل الصفحات`
- **hi** हिन्दी: `पेज ब्रेक की जगह ख़ाली लाइनें`
- **mr** मराठी: `पान बदलाऐवजी रिकाम्या ओळी`
- **ja** 日本語: `改ページ代わりの空行`
- **zh-Hans** 简体中文: `用空行代替分页`

### `store.ebk.n.tabs`

- **en** (source, Claude's): Tab characters
- **es** Español: `Tabulaciones`
- **fr** Français: `Tabulations`
- **de** Deutsch: `Tabulatorzeichen`
- **it** Italiano: `Caratteri di tabulazione`
- **pt** Português: `Tabulações`
- **nl** Nederlands: `Tabtekens`
- **pl** Polski: `Znaki tabulacji`
- **ru** Русский: `Символы табуляции`
- **tr** Türkçe: `Sekme karakterleri`
- **ar** العربية: `محارف الجدولة`
- **hi** हिन्दी: `टैब अक्षर`
- **mr** मराठी: `टॅब अक्षरे`
- **ja** 日本語: `タブ文字`
- **zh-Hans** 简体中文: `制表符`

### `store.ebk.n.headings`

- **en** (source, Claude's): Chapter headings
- **es** Español: `Encabezados de capítulo`
- **fr** Français: `Titres de chapitre`
- **de** Deutsch: `Kapitelüberschriften`
- **it** Italiano: `Titoli dei capitoli`
- **pt** Português: `Títulos de capítulo`
- **nl** Nederlands: `Hoofdstuktitels`
- **pl** Polski: `Tytuły rozdziałów`
- **ru** Русский: `Заголовки глав`
- **tr** Türkçe: `Bölüm başlıkları`
- **ar** العربية: `عناوين الفصول`
- **hi** हिन्दी: `अध्याय शीर्षक`
- **mr** मराठी: `प्रकरणांची शीर्षके`
- **ja** 日本語: `章見出し`
- **zh-Hans** 简体中文: `章节标题`

### `store.ebk.n.noteLinks`

- **en** (source, Claude's): Footnotes linked both ways
- **es** Español: `Notas enlazadas en ambos sentidos`
- **fr** Français: `Notes liées dans les deux sens`
- **de** Deutsch: `Fußnoten in beide Richtungen verlinkt`
- **it** Italiano: `Note collegate in entrambi i sensi`
- **pt** Português: `Notas ligadas nos dois sentidos`
- **nl** Nederlands: `Voetnoten in beide richtingen gelinkt`
- **pl** Polski: `Przypisy połączone w obie strony`
- **ru** Русский: `Сноски со ссылками в обе стороны`
- **tr** Türkçe: `İki yönlü bağlı dipnotlar`
- **ar** العربية: `حواشٍ مرتبطة في الاتجاهين`
- **hi** हिन्दी: `दोनों ओर से जुड़े फ़ुटनोट`
- **mr** मराठी: `दोन्ही बाजूंनी जोडलेल्या तळटीपा`
- **ja** 日本語: `双方向にリンクした脚注`
- **zh-Hans** 简体中文: `双向链接的脚注`

### `store.ebk.n.twoWay`

- **en** (source, Claude's): Two-way links that aren't footnotes
- **es** Español: `Enlaces de ida y vuelta que no son notas`
- **fr** Français: `Liens aller-retour qui ne sont pas des notes`
- **de** Deutsch: `Wechselseitige Links, die keine Fußnoten sind`
- **it** Italiano: `Link di andata e ritorno che non sono note`
- **pt** Português: `Ligações de ida e volta que não são notas`
- **nl** Nederlands: `Wederzijdse links die geen voetnoten zijn`
- **pl** Polski: `Linki w obie strony, które nie są przypisami`
- **ru** Русский: `Двусторонние ссылки, которые не сноски`
- **tr** Türkçe: `Dipnot olmayan iki yönlü bağlantılar`
- **ar** العربية: `روابط في الاتجاهين ليست حواشي`
- **hi** हिन्दी: `फ़ुटनोट न होते हुए दोनों ओर के लिंक`
- **mr** मराठी: `तळटीप नसलेल्या दोन्ही बाजूंच्या लिंक`
- **ja** 日本語: `脚注以外の双方向リンク`
- **zh-Hans** 简体中文: `不是脚注的双向链接`

### `store.ebk.n.linkText`

- **en** (source, Claude's): Link wording
- **es** Español: `Texto de los enlaces`
- **fr** Français: `Libellé des liens`
- **de** Deutsch: `Linktext`
- **it** Italiano: `Testo dei link`
- **pt** Português: `Texto das ligações`
- **nl** Nederlands: `Linktekst`
- **pl** Polski: `Tekst linków`
- **ru** Русский: `Текст ссылок`
- **tr** Türkçe: `Bağlantı metni`
- **ar** العربية: `صياغة الروابط`
- **hi** हिन्दी: `लिंक के शब्द`
- **mr** मराठी: `लिंकचे शब्द`
- **ja** 日本語: `リンクの文言`
- **zh-Hans** 简体中文: `链接文字`

### `store.ebk.n.storeLinks`

- **en** (source, Claude's): Links to other stores
- **es** Español: `Enlaces a otras tiendas`
- **fr** Français: `Liens vers d’autres boutiques`
- **de** Deutsch: `Links zu anderen Shops`
- **it** Italiano: `Link ad altri store`
- **pt** Português: `Ligações para outras lojas`
- **nl** Nederlands: `Links naar andere winkels`
- **pl** Polski: `Linki do innych sklepów`
- **ru** Русский: `Ссылки на другие магазины`
- **tr** Türkçe: `Başka mağazalara bağlantılar`
- **ar** العربية: `روابط إلى متاجر أخرى`
- **hi** हिन्दी: `दूसरे स्टोरों के लिंक`
- **mr** मराठी: `इतर स्टोअरच्या लिंक`
- **ja** 日本語: `他ストアへのリンク`
- **zh-Hans** 简体中文: `指向其他商店的链接`

### `store.ebk.n.refs`

- **en** (source, Claude's): Links and file references
- **es** Español: `Enlaces y referencias a archivos`
- **fr** Français: `Liens et références de fichiers`
- **de** Deutsch: `Links und Dateiverweise`
- **it** Italiano: `Link e riferimenti ai file`
- **pt** Português: `Ligações e referências a ficheiros`
- **nl** Nederlands: `Links en bestandsverwijzingen`
- **pl** Polski: `Linki i odwołania do plików`
- **ru** Русский: `Ссылки и ссылки на файлы`
- **tr** Türkçe: `Bağlantılar ve dosya başvuruları`
- **ar** العربية: `الروابط والإحالات إلى الملفات`
- **hi** हिन्दी: `लिंक और फ़ाइल संदर्भ`
- **mr** मराठी: `लिंक आणि फाइल संदर्भ`
- **ja** 日本語: `リンクとファイル参照`
- **zh-Hans** 简体中文: `链接和文件引用`

### `store.ebk.n.fileMatch`

- **en** (source, Claude's): File matches your book's details
- **es** Español: `El archivo coincide con los datos del libro`
- **fr** Français: `Le fichier correspond aux informations du livre`
- **de** Deutsch: `Datei passt zu den Angaben des Buchs`
- **it** Italiano: `Il file corrisponde ai dati del libro`
- **pt** Português: `O ficheiro coincide com os dados do livro`
- **nl** Nederlands: `Bestand klopt met de gegevens van het boek`
- **pl** Polski: `Plik zgadza się z danymi książki`
- **ru** Русский: `Файл совпадает с данными книги`
- **tr** Türkçe: `Dosya kitabın bilgileriyle uyuşuyor`
- **ar** العربية: `الملف يطابق بيانات كتابك`
- **hi** हिन्दी: `फ़ाइल किताब की जानकारी से मेल खाती है`
- **mr** मराठी: `फाइल पुस्तकाच्या माहितीशी जुळते`
- **ja** 日本語: `ファイルと本の情報の一致`
- **zh-Hans** 简体中文: `文件与本书信息一致`

### `store.ebk.n.a11y`

- **en** (source, Claude's): Accessibility
- **es** Español: `Accesibilidad`
- **fr** Français: `Accessibilité`
- **de** Deutsch: `Barrierefreiheit`
- **it** Italiano: `Accessibilità`
- **pt** Português: `Acessibilidade`
- **nl** Nederlands: `Toegankelijkheid`
- **pl** Polski: `Dostępność`
- **ru** Русский: `Доступность`
- **tr** Türkçe: `Erişilebilirlik`
- **ar** العربية: `إمكانية الوصول`
- **hi** हिन्दी: `सुलभता`
- **mr** मराठी: `सुलभता`
- **ja** 日本語: `アクセシビリティ`
- **zh-Hans** 简体中文: `无障碍`

### `store.ebk.f.epub`

- **en** (source, Claude's): This package doesn't open the way an EPUB must: its first file must be the mimetype, and its package document must be readable.
- **es** Español: `Este paquete no se abre como debe un EPUB: su primer archivo debe ser el mimetype y su documento de paquete debe poder leerse.`
- **fr** Français: `Ce paquet ne s’ouvre pas comme doit le faire un EPUB : son premier fichier doit être le mimetype, et son document de paquet doit être lisible.`
- **de** Deutsch: `Dieses Paket öffnet sich nicht so, wie ein EPUB es muss: Seine erste Datei muss mimetype sein, und sein Paketdokument muss lesbar sein.`
- **it** Italiano: `Questo pacchetto non si apre come deve un EPUB: il primo file deve essere il mimetype e il documento del pacchetto deve essere leggibile.`
- **pt** Português: `Este pacote não abre como um EPUB tem de abrir: o primeiro ficheiro tem de ser o mimetype e o documento do pacote tem de ser legível.`
- **nl** Nederlands: `Dit pakket opent niet zoals een EPUB moet: het eerste bestand moet mimetype zijn en het pakketdocument moet leesbaar zijn.`
- **pl** Polski: `Ten pakiet nie otwiera się tak, jak musi EPUB: pierwszym plikiem musi być mimetype, a dokument pakietu musi być czytelny.`
- **ru** Русский: `Этот пакет открывается не так, как должен EPUB: первым файлом должен быть mimetype, а документ пакета должен читаться.`
- **tr** Türkçe: `Bu paket bir EPUB'ın açılması gerektiği gibi açılmıyor: ilk dosyası mimetype olmalı ve paket belgesi okunabilmeli.`
- **ar** العربية: `هذه الحزمة لا تُفتح كما يجب أن يُفتح ملف EPUB: يجب أن يكون أول ملف فيها mimetype، وأن تكون وثيقة الحزمة مقروءة.`
- **hi** हिन्दी: `यह पैकेज वैसे नहीं खुलता जैसे EPUB को खुलना चाहिए: इसकी पहली फ़ाइल mimetype होनी चाहिए, और इसका पैकेज दस्तावेज़ पढ़ा जा सकना चाहिए।`
- **mr** मराठी: `हे पॅकेज EPUB ने जसे उघडायला हवे तसे उघडत नाही: त्याची पहिली फाइल mimetype असायला हवी, आणि त्याचा पॅकेज दस्तऐवज वाचता यायला हवा.`
- **ja** 日本語: `このパッケージは EPUB として正しく開けません。最初のファイルは mimetype であり、パッケージ文書が読める必要があります。`
- **zh-Hans** 简体中文: `这个包无法像 EPUB 那样打开：第一个文件必须是 mimetype，包文档必须可读。`

### `store.ebk.f.mobi`

- **en** (source, Claude's): Beuk makes EPUB files, not MOBI.
- **es** Español: `Beuk crea archivos EPUB, no MOBI.`
- **fr** Français: `Beuk produit des fichiers EPUB, pas MOBI.`
- **de** Deutsch: `Beuk erstellt EPUB-Dateien, keine MOBI-Dateien.`
- **it** Italiano: `Beuk crea file EPUB, non MOBI.`
- **pt** Português: `O Beuk faz ficheiros EPUB, não MOBI.`
- **nl** Nederlands: `Beuk maakt EPUB-bestanden, geen MOBI.`
- **pl** Polski: `Beuk tworzy pliki EPUB, nie MOBI.`
- **ru** Русский: `Beuk делает файлы EPUB, а не MOBI.`
- **tr** Türkçe: `Beuk MOBI değil, EPUB dosyaları üretir.`
- **ar** العربية: `يصنع Beuk ملفات EPUB، لا MOBI.`
- **hi** हिन्दी: `Beuk EPUB फ़ाइलें बनाता है, MOBI नहीं।`
- **mr** मराठी: `Beuk EPUB फाइली बनवतो, MOBI नाही.`
- **ja** 日本語: `Beuk が作るのは EPUB ファイルで、MOBI ではありません。`
- **zh-Hans** 简体中文: `Beuk 生成的是 EPUB 文件，不是 MOBI。`

### `store.ebk.f.size`

- **en** (source, Claude's): The files in this EPUB come to {size} before compression; the limit is {max}.
- **es** Español: `Los archivos de este EPUB suman {size} sin comprimir; el límite es {max}.`
- **fr** Français: `Les fichiers de cet EPUB totalisent {size} avant compression ; la limite est de {max}.`
- **de** Deutsch: `Die Dateien in diesem EPUB ergeben unkomprimiert {size}; die Grenze liegt bei {max}.`
- **it** Italiano: `I file di questo EPUB arrivano a {size} non compressi; il limite è {max}.`
- **pt** Português: `Os ficheiros deste EPUB somam {size} sem compressão; o limite é {max}.`
- **nl** Nederlands: `De bestanden in deze EPUB komen ongecomprimeerd op {size}; de grens is {max}.`
- **pl** Polski: `Pliki tego EPUB-a mają razem {size} przed kompresją; limit to {max}.`
- **ru** Русский: `Файлы этого EPUB без сжатия занимают {size}; предел — {max}.`
- **tr** Türkçe: `Bu EPUB'daki dosyalar sıkıştırılmadan {size} tutuyor; sınır {max}.`
- **ar** العربية: `تبلغ ملفات هذا الـ EPUB {size} قبل الضغط؛ والحد {max}.`
- **hi** हिन्दी: `इस EPUB की फ़ाइलें बिना कम्प्रेशन के {size} हैं; सीमा {max} है।`
- **mr** मराठी: `या EPUB मधल्या फाइली दाबण्यापूर्वी {size} आहेत; मर्यादा {max} आहे.`
- **ja** 日本語: `この EPUB のファイルは圧縮前で {size} です。上限は {max} です。`
- **zh-Hans** 简体中文: `这个 EPUB 中的文件未压缩时共 {size}；上限为 {max}。`

### `store.ebk.f.av`

- **en** (source, Claude's): This EPUB carries {size} of audio and video; the limit is {max}.
- **es** Español: `Este EPUB lleva {size} de audio y vídeo; el límite es {max}.`
- **fr** Français: `Cet EPUB contient {size} d’audio et de vidéo ; la limite est de {max}.`
- **de** Deutsch: `Dieses EPUB enthält {size} Audio und Video; die Grenze liegt bei {max}.`
- **it** Italiano: `Questo EPUB contiene {size} di audio e video; il limite è {max}.`
- **pt** Português: `Este EPUB leva {size} de áudio e vídeo; o limite é {max}.`
- **nl** Nederlands: `Deze EPUB bevat {size} audio en video; de grens is {max}.`
- **pl** Polski: `Ten EPUB zawiera {size} dźwięku i wideo; limit to {max}.`
- **ru** Русский: `В этом EPUB {size} аудио и видео; предел — {max}.`
- **tr** Türkçe: `Bu EPUB {size} ses ve video taşıyor; sınır {max}.`
- **ar** العربية: `يحمل هذا الـ EPUB {size} من الصوت والفيديو؛ والحد {max}.`
- **hi** हिन्दी: `इस EPUB में {size} ऑडियो और वीडियो है; सीमा {max} है।`
- **mr** मराठी: `या EPUB मध्ये {size} ऑडिओ आणि व्हिडिओ आहे; मर्यादा {max} आहे.`
- **ja** 日本語: `この EPUB には {size} の音声と動画が含まれています。上限は {max} です。`
- **zh-Hans** 简体中文: `这个 EPUB 含有 {size} 的音频和视频；上限为 {max}。`

### `store.ebk.f.htmlSize`

- **en** (source, Claude's): These page files are {max} or larger: {list}.
- **es** Español: `Estos archivos de página miden {max} o más: {list}.`
- **fr** Français: `Ces fichiers de page font {max} ou plus : {list}.`
- **de** Deutsch: `Diese Seitendateien sind {max} oder größer: {list}.`
- **it** Italiano: `Questi file di pagina sono di {max} o più: {list}.`
- **pt** Português: `Estes ficheiros de página têm {max} ou mais: {list}.`
- **nl** Nederlands: `Deze paginabestanden zijn {max} of groter: {list}.`
- **pl** Polski: `Te pliki stron mają {max} lub więcej: {list}.`
- **ru** Русский: `Эти файлы страниц занимают {max} или больше: {list}.`
- **tr** Türkçe: `Bu sayfa dosyaları {max} ya da daha büyük: {list}.`
- **ar** العربية: `ملفات الصفحات هذه بحجم {max} أو أكبر: {list}.`
- **hi** हिन्दी: `ये पेज फ़ाइलें {max} या उससे बड़ी हैं: {list}।`
- **mr** मराठी: `या पान फाइली {max} किंवा त्याहून मोठ्या आहेत: {list}.`
- **ja** 日本語: `次のページファイルは {max} 以上です：{list}。`
- **zh-Hans** 简体中文: `以下页面文件达到 {max} 或更大：{list}。`

### `store.ebk.f.htmlCount`

- **en** (source, Claude's): This EPUB has {k} page (HTML) files; it must have fewer than {max}.
- **es** Español: `Este EPUB tiene {k} archivos de página (HTML); debe tener menos de {max}.`
- **fr** Français: `Cet EPUB compte {k} fichiers de page (HTML) ; il doit en avoir moins de {max}.`
- **de** Deutsch: `Dieses EPUB hat {k} Seitendateien (HTML); es müssen weniger als {max} sein.`
- **it** Italiano: `Questo EPUB ha {k} file di pagina (HTML); devono essere meno di {max}.`
- **pt** Português: `Este EPUB tem {k} ficheiros de página (HTML); tem de ter menos de {max}.`
- **nl** Nederlands: `Deze EPUB heeft {k} paginabestanden (HTML); dat moeten er minder dan {max} zijn.`
- **pl** Polski: `Ten EPUB ma plików stron (HTML): {k}; musi ich mieć mniej niż {max}.`
- **ru** Русский: `В этом EPUB файлов страниц (HTML): {k}; их должно быть меньше {max}.`
- **tr** Türkçe: `Bu EPUB'da sayfa (HTML) dosyası sayısı: {k}; {max} değerinden az olmalı.`
- **ar** العربية: `عدد ملفات الصفحات (HTML) في هذا الـ EPUB: {k}؛ ويجب أن يكون أقل من {max}.`
- **hi** हिन्दी: `इस EPUB में पेज (HTML) फ़ाइलें: {k}; ये {max} से कम होनी चाहिए।`
- **mr** मराठी: `या EPUB मध्ये पान (HTML) फाइली: {k}; त्या {max} पेक्षा कमी असायला हव्यात.`
- **ja** 日本語: `この EPUB のページ（HTML）ファイル数：{k}。{max} 未満である必要があります。`
- **zh-Hans** 简体中文: `这个 EPUB 的页面（HTML）文件数：{k}；必须少于 {max}。`

### `store.ebk.f.foundIn`

- **en** (source, Claude's): Found in: {list}.
- **es** Español: `Encontrado en: {list}.`
- **fr** Français: `Trouvé dans : {list}.`
- **de** Deutsch: `Gefunden in: {list}.`
- **it** Italiano: `Trovato in: {list}.`
- **pt** Português: `Encontrado em: {list}.`
- **nl** Nederlands: `Gevonden in: {list}.`
- **pl** Polski: `Znaleziono w: {list}.`
- **ru** Русский: `Найдено в: {list}.`
- **tr** Türkçe: `Bulunduğu yer: {list}.`
- **ar** العربية: `وُجد في: {list}.`
- **hi** हिन्दी: `यहाँ मिला: {list}।`
- **mr** मराठी: `इथे सापडले: {list}.`
- **ja** 日本語: `見つかった場所：{list}。`
- **zh-Hans** 简体中文: `所在位置：{list}。`

### `store.ebk.f.coverPage`

- **en** (source, Claude's): This EPUB has a cover page of its own ({file}) as well as the cover image.
- **es** Español: `Este EPUB tiene una página de cubierta propia ({file}) además de la imagen de cubierta.`
- **fr** Français: `Cet EPUB a sa propre page de couverture ({file}) en plus de l’image de couverture.`
- **de** Deutsch: `Dieses EPUB hat neben dem Umschlagbild eine eigene Umschlagseite ({file}).`
- **it** Italiano: `Questo EPUB ha una sua pagina di copertina ({file}) oltre all'immagine di copertina.`
- **pt** Português: `Este EPUB tem uma página de capa própria ({file}) além da imagem de capa.`
- **nl** Nederlands: `Deze EPUB heeft naast de omslagafbeelding een eigen omslagpagina ({file}).`
- **pl** Polski: `Ten EPUB ma własną stronę okładki ({file}) oprócz obrazu okładki.`
- **ru** Русский: `В этом EPUB есть собственная страница обложки ({file}) помимо изображения обложки.`
- **tr** Türkçe: `Bu EPUB'da kapak resminin yanında kendine ait bir kapak sayfası ({file}) da var.`
- **ar** العربية: `لهذا الـ EPUB صفحة غلاف خاصة ({file}) إلى جانب صورة الغلاف.`
- **hi** हिन्दी: `इस EPUB में कवर तस्वीर के साथ अपना अलग कवर पेज ({file}) भी है।`
- **mr** मराठी: `या EPUB मध्ये मुखपृष्ठ चित्राबरोबर स्वतःचे वेगळे मुखपृष्ठ पान ({file}) आहे.`
- **ja** 日本語: `この EPUB には、カバー画像とは別に独自のカバーページ（{file}）があります。`
- **zh-Hans** 简体中文: `这个 EPUB 除了封面图片外，还有一个单独的封面页（{file}）。`

### `store.ebk.f.reflowable`

- **en** (source, Claude's): This book is reflowable, so the fixed-layout rules don't apply.
- **es** Español: `Este libro es de texto adaptable, así que las reglas de diseño fijo no se aplican.`
- **fr** Français: `Ce livre est recomposable ; les règles de mise en page fixe ne s’appliquent donc pas.`
- **de** Deutsch: `Dieses Buch hat umfließenden Text, daher gelten die Regeln für festes Layout nicht.`
- **it** Italiano: `Questo libro è a testo adattabile, quindi le regole del layout fisso non si applicano.`
- **pt** Português: `Este livro é de texto ajustável, por isso as regras de paginação fixa não se aplicam.`
- **nl** Nederlands: `Dit boek heeft doorlopende tekst, dus de regels voor vaste opmaak gelden niet.`
- **pl** Polski: `Ta książka ma tekst dopasowujący się do ekranu, więc zasady stałego układu jej nie dotyczą.`
- **ru** Русский: `В этой книге текст перетекает, поэтому правила фиксированной вёрстки к ней не относятся.`
- **tr** Türkçe: `Bu kitabın metni akışkan, bu yüzden sabit düzen kuralları geçerli değil.`
- **ar** العربية: `نص هذا الكتاب متدفق، لذا لا تنطبق عليه قواعد التخطيط الثابت.`
- **hi** हिन्दी: `यह किताब रीफ़्लो होने वाली है, इसलिए फ़िक्स्ड-लेआउट नियम लागू नहीं होते।`
- **mr** मराठी: `हे पुस्तक रीफ्लो होणारे आहे, म्हणून फिक्स्ड-लेआउटचे नियम लागू होत नाहीत.`
- **ja** 日本語: `この本はリフロー型なので、固定レイアウトのルールは当てはまりません。`
- **zh-Hans** 简体中文: `这本书是流式排版，因此固定版式的规则不适用。`

### `store.ebk.f.fixedLayout`

- **en** (source, Claude's): This package says it is fixed layout ({layout}). Beuk only checks reflowable books.
- **es** Español: `Este paquete dice que es de diseño fijo ({layout}). Beuk solo comprueba libros de texto adaptable.`
- **fr** Français: `Ce paquet se déclare en mise en page fixe ({layout}). Beuk ne vérifie que les livres recomposables.`
- **de** Deutsch: `Dieses Paket gibt ein festes Layout an ({layout}). Beuk prüft nur Bücher mit umfließendem Text.`
- **it** Italiano: `Questo pacchetto si dichiara a layout fisso ({layout}). Beuk verifica solo libri a testo adattabile.`
- **pt** Português: `Este pacote declara paginação fixa ({layout}). O Beuk só verifica livros de texto ajustável.`
- **nl** Nederlands: `Dit pakket geeft een vaste opmaak op ({layout}). Beuk controleert alleen boeken met doorlopende tekst.`
- **pl** Polski: `Ten pakiet deklaruje stały układ ({layout}). Beuk sprawdza tylko książki z tekstem dopasowującym się do ekranu.`
- **ru** Русский: `Этот пакет объявлен как фиксированная вёрстка ({layout}). Beuk проверяет только книги с перетекающим текстом.`
- **tr** Türkçe: `Bu paket sabit düzenli olduğunu söylüyor ({layout}). Beuk yalnızca akışkan metinli kitapları denetler.`
- **ar** العربية: `تقول هذه الحزمة إنها بتخطيط ثابت ({layout}). لا يفحص Beuk إلا الكتب ذات النص المتدفق.`
- **hi** हिन्दी: `यह पैकेज ख़ुद को फ़िक्स्ड लेआउट ({layout}) बताता है। Beuk सिर्फ़ रीफ़्लो होने वाली किताबें जाँचता है।`
- **mr** मराठी: `हे पॅकेज स्वतःला फिक्स्ड लेआउट ({layout}) म्हणते. Beuk फक्त रीफ्लो होणारी पुस्तके तपासतो.`
- **ja** 日本語: `このパッケージは固定レイアウト（{layout}）と宣言しています。Beuk が確認するのはリフロー型の本だけです。`
- **zh-Hans** 简体中文: `这个包声明为固定版式（{layout}）。Beuk 只检查流式排版的书。`

### `store.ebk.f.noCover`

- **en** (source, Claude's): Beuk has no cover for this book, so it couldn't check one. KDP asks for the cover at title setup: check the file you upload against these numbers.
- **es** Español: `Beuk no tiene cubierta para este libro, así que no pudo comprobarla. KDP pide la cubierta al configurar el título: comprueba el archivo que subas con estas cifras.`
- **fr** Français: `Beuk n’a pas de couverture pour ce livre et n’a donc pas pu la vérifier. KDP demande la couverture lors de la création du titre : vérifiez le fichier que vous enverrez au regard de ces chiffres.`
- **de** Deutsch: `Beuk hat für dieses Buch keinen Umschlag und konnte daher keinen prüfen. KDP verlangt den Umschlag beim Anlegen des Titels: Prüfe die Datei, die du hochlädst, anhand dieser Zahlen.`
- **it** Italiano: `Beuk non ha una copertina per questo libro, quindi non ha potuto verificarla. KDP chiede la copertina alla configurazione del titolo: controlla il file che caricherai con questi numeri.`
- **pt** Português: `O Beuk não tem capa para este livro, por isso não a pôde verificar. A KDP pede a capa ao configurar o título: verifique o ficheiro que enviar com estes números.`
- **nl** Nederlands: `Beuk heeft geen omslag voor dit boek en kon er dus geen controleren. KDP vraagt het omslag bij het aanmaken van de titel: controleer het bestand dat je uploadt aan deze getallen.`
- **pl** Polski: `Beuk nie ma okładki tej książki, więc nie mógł jej sprawdzić. KDP prosi o okładkę przy zakładaniu tytułu: sprawdź przesyłany plik według tych liczb.`
- **ru** Русский: `У Beuk нет обложки этой книги, поэтому проверить её он не смог. KDP запрашивает обложку при создании издания: сверьте загружаемый файл с этими цифрами.`
- **tr** Türkçe: `Beuk'ta bu kitap için kapak yok, bu yüzden bir kapak denetleyemedi. KDP kapağı başlık kurulumunda istiyor: yükleyeceğiniz dosyayı bu sayılarla karşılaştırın.`
- **ar** العربية: `ليس لدى Beuk غلاف لهذا الكتاب، لذا لم يستطع فحص غلاف. تطلب KDP الغلاف عند إعداد العنوان: افحص الملف الذي سترفعه وفق هذه الأرقام.`
- **hi** हिन्दी: `Beuk के पास इस किताब का कवर नहीं है, इसलिए वह कवर नहीं जाँच सका। KDP टाइटल सेटअप पर कवर माँगता है: जो फ़ाइल आप अपलोड करेंगे उसे इन संख्याओं से जाँचें।`
- **mr** मराठी: `Beuk कडे या पुस्तकाचे मुखपृष्ठ नाही, म्हणून ते तपासता आले नाही. KDP शीर्षक सेटअपच्या वेळी मुखपृष्ठ मागते: तुम्ही अपलोड कराल ती फाइल या आकड्यांनुसार तपासा.`
- **ja** 日本語: `この本のカバーが Beuk にないため、確認できませんでした。KDP はタイトル設定の際にカバーを求めます。アップロードするファイルをこれらの数値で確認してください。`
- **zh-Hans** 简体中文: `Beuk 没有这本书的封面，因此无法检查。KDP 会在设置书目时要求上传封面：请按这些数字检查你要上传的文件。`

### `store.ebk.f.coverUnread`

- **en** (source, Claude's): Beuk couldn't read the cover picture's size or type.
- **es** Español: `Beuk no pudo leer el tamaño ni el tipo de la imagen de cubierta.`
- **fr** Français: `Beuk n’a pas pu lire la taille ou le type de l’image de couverture.`
- **de** Deutsch: `Beuk konnte Größe oder Typ des Umschlagbilds nicht lesen.`
- **it** Italiano: `Beuk non è riuscito a leggere dimensioni o tipo dell'immagine di copertina.`
- **pt** Português: `O Beuk não conseguiu ler o tamanho nem o tipo da imagem da capa.`
- **nl** Nederlands: `Beuk kon het formaat of type van de omslagafbeelding niet lezen.`
- **pl** Polski: `Beuk nie mógł odczytać rozmiaru ani typu obrazu okładki.`
- **ru** Русский: `Beuk не смог прочитать размер или тип изображения обложки.`
- **tr** Türkçe: `Beuk kapak resminin boyutunu ya da türünü okuyamadı.`
- **ar** العربية: `لم يستطع Beuk قراءة مقاس صورة الغلاف أو نوعها.`
- **hi** हिन्दी: `Beuk कवर तस्वीर का साइज़ या प्रकार नहीं पढ़ सका।`
- **mr** मराठी: `Beuk मुखपृष्ठ चित्राचा आकार किंवा प्रकार वाचू शकला नाही.`
- **ja** 日本語: `Beuk はカバー画像のサイズまたは形式を読み取れませんでした。`
- **zh-Hans** 简体中文: `Beuk 无法读取封面图片的尺寸或类型。`

### `store.ebk.f.coverPx`

- **en** (source, Claude's): Your cover is {w} × {h} px; KDP's minimum is {minW} px wide and {minH} px tall.
- **es** Español: `Tu cubierta mide {w} × {h} px; el mínimo de KDP es {minW} px de ancho y {minH} px de alto.`
- **fr** Français: `Votre couverture fait {w} × {h} px ; le minimum de KDP est de {minW} px de large et {minH} px de haut.`
- **de** Deutsch: `Dein Umschlag ist {w} × {h} px groß; KDPs Minimum ist {minW} px breit und {minH} px hoch.`
- **it** Italiano: `La tua copertina misura {w} × {h} px; il minimo di KDP è {minW} px di larghezza e {minH} px di altezza.`
- **pt** Português: `A sua capa tem {w} × {h} px; o mínimo da KDP é {minW} px de largura e {minH} px de altura.`
- **nl** Nederlands: `Je omslag is {w} × {h} px; het minimum van KDP is {minW} px breed en {minH} px hoog.`
- **pl** Polski: `Twoja okładka ma {w} × {h} px; minimum KDP to {minW} px szerokości i {minH} px wysokości.`
- **ru** Русский: `Ваша обложка {w} × {h} px; минимум KDP — {minW} px в ширину и {minH} px в высоту.`
- **tr** Türkçe: `Kapağınız {w} × {h} px; KDP'nin en azı {minW} px genişlik ve {minH} px yükseklik.`
- **ar** العربية: `مقاس غلافك {w} × {h} px؛ والحد الأدنى لدى KDP عرض {minW} px وارتفاع {minH} px.`
- **hi** हिन्दी: `आपका कवर {w} × {h} px है; KDP का न्यूनतम {minW} px चौड़ा और {minH} px ऊँचा है।`
- **mr** मराठी: `तुमचे मुखपृष्ठ {w} × {h} px आहे; KDP चे किमान {minW} px रुंद आणि {minH} px उंच आहे.`
- **ja** 日本語: `カバーは {w} × {h} px です。KDP の最小は幅 {minW} px、高さ {minH} px です。`
- **zh-Hans** 简体中文: `你的封面为 {w} × {h} px；KDP 的最小值为宽 {minW} px、高 {minH} px。`

### `store.ebk.f.coverShown`

- **en** (source, Claude's): Your cover's shortest side is {s} px; KDP doesn't show covers under {min} px on its website.
- **es** Español: `El lado más corto de tu cubierta mide {s} px; KDP no muestra en su web las cubiertas de menos de {min} px.`
- **fr** Français: `Le plus petit côté de votre couverture fait {s} px ; KDP n’affiche pas sur son site les couvertures de moins de {min} px.`
- **de** Deutsch: `Die kürzeste Seite deines Umschlags misst {s} px; KDP zeigt Umschläge unter {min} px nicht auf seiner Website.`
- **it** Italiano: `Il lato più corto della tua copertina misura {s} px; KDP non mostra sul suo sito le copertine sotto i {min} px.`
- **pt** Português: `O lado mais curto da sua capa tem {s} px; a KDP não mostra no seu site capas com menos de {min} px.`
- **nl** Nederlands: `De kortste zijde van je omslag is {s} px; KDP toont omslagen onder {min} px niet op zijn website.`
- **pl** Polski: `Krótszy bok twojej okładki ma {s} px; KDP nie pokazuje na swojej stronie okładek poniżej {min} px.`
- **ru** Русский: `Короткая сторона вашей обложки — {s} px; KDP не показывает на сайте обложки меньше {min} px.`
- **tr** Türkçe: `Kapağınızın kısa kenarı {s} px; KDP {min} px altındaki kapakları web sitesinde göstermiyor.`
- **ar** العربية: `أقصر ضلع في غلافك {s} px؛ ولا تعرض KDP على موقعها الأغلفة التي تقل عن {min} px.`
- **hi** हिन्दी: `आपके कवर की छोटी भुजा {s} px है; KDP अपनी वेबसाइट पर {min} px से छोटे कवर नहीं दिखाता।`
- **mr** मराठी: `तुमच्या मुखपृष्ठाची लहान बाजू {s} px आहे; KDP आपल्या वेबसाइटवर {min} px पेक्षा लहान मुखपृष्ठे दाखवत नाही.`
- **ja** 日本語: `カバーの短辺は {s} px です。KDP は {min} px 未満のカバーをウェブサイトに表示しません。`
- **zh-Hans** 简体中文: `你的封面短边为 {s} px；KDP 不会在网站上显示短边小于 {min} px 的封面。`

### `store.ebk.f.coverMax`

- **en** (source, Claude's): Your cover is {w} × {h} px; KDP says no side should be over {max} px.
- **es** Español: `Tu cubierta mide {w} × {h} px; KDP dice que ningún lado debe pasar de {max} px.`
- **fr** Français: `Votre couverture fait {w} × {h} px ; KDP dit qu’aucun côté ne devrait dépasser {max} px.`
- **de** Deutsch: `Dein Umschlag ist {w} × {h} px groß; laut KDP sollte keine Seite über {max} px liegen.`
- **it** Italiano: `La tua copertina misura {w} × {h} px; KDP dice che nessun lato dovrebbe superare {max} px.`
- **pt** Português: `A sua capa tem {w} × {h} px; a KDP diz que nenhum lado deve passar de {max} px.`
- **nl** Nederlands: `Je omslag is {w} × {h} px; volgens KDP mag geen zijde groter zijn dan {max} px.`
- **pl** Polski: `Twoja okładka ma {w} × {h} px; według KDP żaden bok nie powinien przekraczać {max} px.`
- **ru** Русский: `Ваша обложка {w} × {h} px; по словам KDP, ни одна сторона не должна быть больше {max} px.`
- **tr** Türkçe: `Kapağınız {w} × {h} px; KDP hiçbir kenarın {max} px'i aşmaması gerektiğini söylüyor.`
- **ar** العربية: `مقاس غلافك {w} × {h} px؛ وتقول KDP إنه لا ينبغي أن يتجاوز أي ضلع {max} px.`
- **hi** हिन्दी: `आपका कवर {w} × {h} px है; KDP कहता है कोई भी भुजा {max} px से ज़्यादा नहीं होनी चाहिए।`
- **mr** मराठी: `तुमचे मुखपृष्ठ {w} × {h} px आहे; KDP म्हणते कोणतीही बाजू {max} px पेक्षा जास्त नसावी.`
- **ja** 日本語: `カバーは {w} × {h} px です。KDP はどの辺も {max} px を超えないようにとしています。`
- **zh-Hans** 简体中文: `你的封面为 {w} × {h} px；KDP 说任何一边都不应超过 {max} px。`

### `store.ebk.f.coverIdeal`

- **en** (source, Claude's): Your cover is {w} × {h} px; KDP's ideal is {iw} × {ih} px.
- **es** Español: `Tu cubierta mide {w} × {h} px; lo ideal para KDP es {iw} × {ih} px.`
- **fr** Français: `Votre couverture fait {w} × {h} px ; l’idéal pour KDP est {iw} × {ih} px.`
- **de** Deutsch: `Dein Umschlag ist {w} × {h} px groß; KDPs Idealmaß ist {iw} × {ih} px.`
- **it** Italiano: `La tua copertina misura {w} × {h} px; l'ideale per KDP è {iw} × {ih} px.`
- **pt** Português: `A sua capa tem {w} × {h} px; o ideal para a KDP é {iw} × {ih} px.`
- **nl** Nederlands: `Je omslag is {w} × {h} px; het ideaal van KDP is {iw} × {ih} px.`
- **pl** Polski: `Twoja okładka ma {w} × {h} px; ideał KDP to {iw} × {ih} px.`
- **ru** Русский: `Ваша обложка {w} × {h} px; идеал KDP — {iw} × {ih} px.`
- **tr** Türkçe: `Kapağınız {w} × {h} px; KDP'nin ideali {iw} × {ih} px.`
- **ar** العربية: `مقاس غلافك {w} × {h} px؛ والمقاس المثالي لدى KDP هو {iw} × {ih} px.`
- **hi** हिन्दी: `आपका कवर {w} × {h} px है; KDP का आदर्श {iw} × {ih} px है।`
- **mr** मराठी: `तुमचे मुखपृष्ठ {w} × {h} px आहे; KDP चा आदर्श {iw} × {ih} px आहे.`
- **ja** 日本語: `カバーは {w} × {h} px です。KDP の理想は {iw} × {ih} px です。`
- **zh-Hans** 简体中文: `你的封面为 {w} × {h} px；KDP 的理想尺寸为 {iw} × {ih} px。`

### `store.ebk.f.coverRatio`

- **en** (source, Claude's): Your cover's height is {r} times its width; KDP's ideal is at least {min}.
- **es** Español: `La altura de tu cubierta es {r} veces su anchura; lo ideal para KDP es al menos {min}.`
- **fr** Français: `La hauteur de votre couverture vaut {r} fois sa largeur ; l’idéal pour KDP est d’au moins {min}.`
- **de** Deutsch: `Dein Umschlag ist {r}-mal so hoch wie breit; KDPs Ideal ist mindestens {min}.`
- **it** Italiano: `L'altezza della tua copertina è {r} volte la larghezza; l'ideale per KDP è almeno {min}.`
- **pt** Português: `A altura da sua capa é {r} vezes a largura; o ideal para a KDP é pelo menos {min}.`
- **nl** Nederlands: `Je omslag is {r} keer zo hoog als breed; het ideaal van KDP is minstens {min}.`
- **pl** Polski: `Wysokość twojej okładki to {r} jej szerokości; ideał KDP to co najmniej {min}.`
- **ru** Русский: `Высота вашей обложки в {r} раза больше ширины; идеал KDP — не меньше {min}.`
- **tr** Türkçe: `Kapağınızın yüksekliği genişliğinin {r} katı; KDP'nin ideali en az {min}.`
- **ar** العربية: `ارتفاع غلافك يساوي {r} ضعف عرضه؛ والمثالي لدى KDP هو {min} على الأقل.`
- **hi** हिन्दी: `आपके कवर की ऊँचाई उसकी चौड़ाई की {r} गुना है; KDP का आदर्श कम से कम {min} है।`
- **mr** मराठी: `तुमच्या मुखपृष्ठाची उंची रुंदीच्या {r} पट आहे; KDP चा आदर्श किमान {min} आहे.`
- **ja** 日本語: `カバーの高さは幅の {r} 倍です。KDP の理想は {min} 以上です。`
- **zh-Hans** 简体中文: `你的封面高度是宽度的 {r} 倍；KDP 的理想比例至少为 {min}。`

### `store.ebk.f.coverType`

- **en** (source, Claude's): Your cover is a {type} file; KDP's cover page names TIFF or JPEG.
- **es** Español: `Tu cubierta es un archivo {type}; la página de cubiertas de KDP indica TIFF o JPEG.`
- **fr** Français: `Votre couverture est un fichier {type} ; la page de KDP sur les couvertures indique TIFF ou JPEG.`
- **de** Deutsch: `Dein Umschlag ist eine {type}-Datei; KDPs Umschlagseite nennt TIFF oder JPEG.`
- **it** Italiano: `La tua copertina è un file {type}; la pagina di KDP sulle copertine indica TIFF o JPEG.`
- **pt** Português: `A sua capa é um ficheiro {type}; a página de capas da KDP indica TIFF ou JPEG.`
- **nl** Nederlands: `Je omslag is een {type}-bestand; KDP’s omslagpagina noemt TIFF of JPEG.`
- **pl** Polski: `Twoja okładka to plik {type}; strona KDP o okładkach wymienia TIFF lub JPEG.`
- **ru** Русский: `Ваша обложка — файл {type}; на странице KDP об обложках названы TIFF или JPEG.`
- **tr** Türkçe: `Kapağınız bir {type} dosyası; KDP'nin kapak sayfası TIFF ya da JPEG diyor.`
- **ar** العربية: `غلافك ملف {type}؛ وصفحة الأغلفة لدى KDP تذكر TIFF أو JPEG.`
- **hi** हिन्दी: `आपका कवर {type} फ़ाइल है; KDP का कवर पेज TIFF या JPEG बताता है।`
- **mr** मराठी: `तुमचे मुखपृष्ठ {type} फाइल आहे; KDP चे मुखपृष्ठ पान TIFF किंवा JPEG सांगते.`
- **ja** 日本語: `カバーは {type} ファイルです。KDP のカバーのページには TIFF または JPEG とあります。`
- **zh-Hans** 简体中文: `你的封面是 {type} 文件；KDP 的封面页面写的是 TIFF 或 JPEG。`

### `store.ebk.f.coverCmyk`

- **en** (source, Claude's): Your cover is saved in CMYK; KDP asks for RGB.
- **es** Español: `Tu cubierta está guardada en CMYK; KDP pide RGB.`
- **fr** Français: `Votre couverture est enregistrée en CMJN ; KDP demande du RVB.`
- **de** Deutsch: `Dein Umschlag ist in CMYK gespeichert; KDP verlangt RGB.`
- **it** Italiano: `La tua copertina è salvata in CMYK; KDP chiede RGB.`
- **pt** Português: `A sua capa está guardada em CMYK; a KDP pede RGB.`
- **nl** Nederlands: `Je omslag is in CMYK opgeslagen; KDP vraagt RGB.`
- **pl** Polski: `Twoja okładka jest zapisana w CMYK; KDP prosi o RGB.`
- **ru** Русский: `Ваша обложка сохранена в CMYK; KDP просит RGB.`
- **tr** Türkçe: `Kapağınız CMYK olarak kaydedilmiş; KDP RGB istiyor.`
- **ar** العربية: `غلافك محفوظ بنمط CMYK؛ وتطلب KDP نمط RGB.`
- **hi** हिन्दी: `आपका कवर CMYK में सेव है; KDP RGB माँगता है।`
- **mr** मराठी: `तुमचे मुखपृष्ठ CMYK मध्ये सेव्ह आहे; KDP RGB मागते.`
- **ja** 日本語: `カバーは CMYK で保存されています。KDP は RGB を求めています。`
- **zh-Hans** 简体中文: `你的封面以 CMYK 保存；KDP 要求 RGB。`

### `store.ebk.f.coverBytes`

- **en** (source, Claude's): Your cover file is {size}. KDP's help page says under {help}; its Publishing Guidelines say {kpg} or less.
- **es** Español: `Tu archivo de cubierta pesa {size}. La página de ayuda de KDP dice menos de {help}; sus directrices de publicación dicen {kpg} o menos.`
- **fr** Français: `Votre fichier de couverture pèse {size}. La page d’aide de KDP dit moins de {help} ; ses consignes de publication disent {kpg} ou moins.`
- **de** Deutsch: `Deine Umschlagdatei ist {size} groß. KDPs Hilfeseite sagt unter {help}; seine Publishing Guidelines sagen {kpg} oder weniger.`
- **it** Italiano: `Il tuo file di copertina pesa {size}. La pagina di aiuto di KDP dice meno di {help}; le sue linee guida di pubblicazione dicono {kpg} o meno.`
- **pt** Português: `O seu ficheiro de capa tem {size}. A página de ajuda da KDP diz menos de {help}; as suas diretrizes de publicação dizem {kpg} ou menos.`
- **nl** Nederlands: `Je omslagbestand is {size}. KDP’s hulppagina zegt onder {help}; zijn publicatierichtlijnen zeggen {kpg} of minder.`
- **pl** Polski: `Twój plik okładki ma {size}. Strona pomocy KDP mówi: poniżej {help}; jego wytyczne publikacji mówią: {kpg} lub mniej.`
- **ru** Русский: `Файл вашей обложки весит {size}. Справка KDP говорит: меньше {help}; его правила публикации говорят: {kpg} или меньше.`
- **tr** Türkçe: `Kapak dosyanız {size}. KDP'nin yardım sayfası {help} altı diyor; yayın yönergeleri {kpg} ya da daha az diyor.`
- **ar** العربية: `حجم ملف غلافك {size}. تقول صفحة المساعدة لدى KDP أقل من {help}؛ وتقول إرشادات النشر لديها {kpg} أو أقل.`
- **hi** हिन्दी: `आपकी कवर फ़ाइल {size} की है। KDP का सहायता पेज {help} से कम कहता है; उसकी प्रकाशन गाइडलाइन {kpg} या कम कहती हैं।`
- **mr** मराठी: `तुमची मुखपृष्ठ फाइल {size} ची आहे. KDP चे मदत पान {help} पेक्षा कमी म्हणते; त्यांची प्रकाशन मार्गदर्शक तत्त्वे {kpg} किंवा कमी म्हणतात.`
- **ja** 日本語: `カバーのファイルは {size} です。KDP のヘルプページは {help} 未満、出版ガイドラインは {kpg} 以下としています。`
- **zh-Hans** 简体中文: `你的封面文件为 {size}。KDP 的帮助页面说小于 {help}；其出版指南说 {kpg} 或更小。`

### `store.ebk.f.edgeLight`

- **en** (source, Claude's): Your cover's edges are light ({pct}% brightness), so it may vanish against a white page.
- **es** Español: `Los bordes de tu cubierta son claros ({pct} % de brillo), así que puede perderse sobre una página blanca.`
- **fr** Français: `Les bords de votre couverture sont clairs ({pct} % de luminosité) ; elle peut se fondre dans une page blanche.`
- **de** Deutsch: `Die Ränder deines Umschlags sind hell ({pct} % Helligkeit), er kann sich also vor einer weißen Seite verlieren.`
- **it** Italiano: `I bordi della tua copertina sono chiari ({pct}% di luminosità), quindi può confondersi con una pagina bianca.`
- **pt** Português: `As margens da sua capa são claras ({pct}% de brilho), por isso pode perder-se numa página branca.`
- **nl** Nederlands: `De randen van je omslag zijn licht ({pct}% helderheid), dus het kan wegvallen tegen een witte pagina.`
- **pl** Polski: `Brzegi twojej okładki są jasne (jasność {pct}%), więc może zniknąć na białej stronie.`
- **ru** Русский: `Края вашей обложки светлые (яркость {pct} %), поэтому на белой странице она может потеряться.`
- **tr** Türkçe: `Kapağınızın kenarları açık renkli (%{pct} parlaklık), bu yüzden beyaz bir sayfada kaybolabilir.`
- **ar** العربية: `حواف غلافك فاتحة (سطوع {pct}%)، لذا قد يختفي على صفحة بيضاء.`
- **hi** हिन्दी: `आपके कवर के किनारे हल्के हैं ({pct}% चमक), इसलिए यह सफ़ेद पेज पर खो सकता है।`
- **mr** मराठी: `तुमच्या मुखपृष्ठाच्या कडा फिकट आहेत ({pct}% उजळपणा), म्हणून ते पांढऱ्या पानावर हरवू शकते.`
- **ja** 日本語: `カバーの縁が明るい（明るさ {pct}%）ため、白いページの上で埋もれるおそれがあります。`
- **zh-Hans** 简体中文: `你的封面边缘颜色较浅（亮度 {pct}%），在白色页面上可能看不清边界。`

### `store.ebk.f.edgePending`

- **en** (source, Claude's): Beuk is still reading the cover's edges; this line updates by itself.
- **es** Español: `Beuk aún está leyendo los bordes de la cubierta; esta línea se actualiza sola.`
- **fr** Français: `Beuk lit encore les bords de la couverture ; cette ligne se met à jour d’elle-même.`
- **de** Deutsch: `Beuk liest die Ränder des Umschlags noch; diese Zeile aktualisiert sich von selbst.`
- **it** Italiano: `Beuk sta ancora leggendo i bordi della copertina; questa riga si aggiorna da sola.`
- **pt** Português: `O Beuk ainda está a ler as margens da capa; esta linha atualiza-se sozinha.`
- **nl** Nederlands: `Beuk leest de randen van het omslag nog; deze regel werkt zichzelf bij.`
- **pl** Polski: `Beuk wciąż odczytuje brzegi okładki; ten wiersz zaktualizuje się sam.`
- **ru** Русский: `Beuk ещё читает края обложки; эта строка обновится сама.`
- **tr** Türkçe: `Beuk kapağın kenarlarını hâlâ okuyor; bu satır kendiliğinden güncellenir.`
- **ar** العربية: `ما يزال Beuk يقرأ حواف الغلاف؛ سيتحدّث هذا السطر وحده.`
- **hi** हिन्दी: `Beuk अभी कवर के किनारे पढ़ रहा है; यह पंक्ति अपने आप बदल जाएगी।`
- **mr** मराठी: `Beuk अजून मुखपृष्ठाच्या कडा वाचत आहे; ही ओळ आपोआप बदलेल.`
- **ja** 日本語: `Beuk はカバーの縁をまだ読み取っています。この行は自動で更新されます。`
- **zh-Hans** 简体中文: `Beuk 仍在读取封面边缘；这一行会自动更新。`

### `store.ebk.f.edgeUnread`

- **en** (source, Claude's): Beuk couldn't read the cover's pixels to measure its edges.
- **es** Español: `Beuk no pudo leer los píxeles de la cubierta para medir sus bordes.`
- **fr** Français: `Beuk n’a pas pu lire les pixels de la couverture pour mesurer ses bords.`
- **de** Deutsch: `Beuk konnte die Pixel des Umschlags nicht lesen, um seine Ränder zu messen.`
- **it** Italiano: `Beuk non è riuscito a leggere i pixel della copertina per misurarne i bordi.`
- **pt** Português: `O Beuk não conseguiu ler os píxeis da capa para medir as margens.`
- **nl** Nederlands: `Beuk kon de pixels van het omslag niet lezen om de randen te meten.`
- **pl** Polski: `Beuk nie mógł odczytać pikseli okładki, by zmierzyć jej brzegi.`
- **ru** Русский: `Beuk не смог прочитать пиксели обложки, чтобы измерить её края.`
- **tr** Türkçe: `Beuk kenarlarını ölçmek için kapağın piksellerini okuyamadı.`
- **ar** العربية: `لم يستطع Beuk قراءة بكسلات الغلاف لقياس حوافه.`
- **hi** हिन्दी: `Beuk किनारे नापने के लिए कवर के पिक्सल नहीं पढ़ सका।`
- **mr** मराठी: `कडा मोजण्यासाठी Beuk मुखपृष्ठाचे पिक्सेल वाचू शकला नाही.`
- **ja** 日本語: `Beuk はカバーのピクセルを読み取れず、縁を測れませんでした。`
- **zh-Hans** 简体中文: `Beuk 无法读取封面的像素来测量边缘。`

### `store.ebk.f.coverTextUpload`

- **en** (source, Claude's): Beuk can't read the words in an uploaded cover picture. Check that it shows the title and author as your book's details spell them.
- **es** Español: `Beuk no puede leer las palabras de una imagen de cubierta subida. Comprueba que muestre el título y el autor tal como los escriben los datos de tu libro.`
- **fr** Français: `Beuk ne peut pas lire les mots d’une image de couverture importée. Vérifiez qu’elle montre le titre et l’auteur tels que les écrivent les informations de votre livre.`
- **de** Deutsch: `Beuk kann die Wörter in einem hochgeladenen Umschlagbild nicht lesen. Prüfe, ob es Titel und Autor so zeigt, wie die Angaben deines Buchs sie schreiben.`
- **it** Italiano: `Beuk non può leggere le parole in un'immagine di copertina caricata. Controlla che mostri titolo e autore come li scrivono i dati del tuo libro.`
- **pt** Português: `O Beuk não consegue ler as palavras de uma imagem de capa carregada. Confirme que mostra o título e o autor tal como os dados do seu livro os escrevem.`
- **nl** Nederlands: `Beuk kan de woorden in een geüploade omslagafbeelding niet lezen. Controleer of die titel en auteur toont zoals de gegevens van je boek ze schrijven.`
- **pl** Polski: `Beuk nie potrafi odczytać słów z przesłanego obrazu okładki. Sprawdź, czy pokazuje tytuł i autora tak, jak zapisują je dane twojej książki.`
- **ru** Русский: `Beuk не может прочитать слова на загруженной картинке обложки. Проверьте, что на ней название и автор написаны так же, как в данных вашей книги.`
- **tr** Türkçe: `Beuk yüklenmiş bir kapak resmindeki sözcükleri okuyamaz. Başlığın ve yazarın kitabınızın bilgilerindeki gibi yazıldığını denetleyin.`
- **ar** العربية: `لا يستطيع Beuk قراءة الكلمات في صورة غلاف مرفوعة. تحقّق من أنها تُظهر العنوان والمؤلف كما تكتبهما بيانات كتابك.`
- **hi** हिन्दी: `Beuk अपलोड की गई कवर तस्वीर के शब्द नहीं पढ़ सकता। जाँचें कि उसमें शीर्षक और लेखक वैसे ही लिखे हैं जैसे आपकी किताब की जानकारी में हैं।`
- **mr** मराठी: `Beuk अपलोड केलेल्या मुखपृष्ठ चित्रातील शब्द वाचू शकत नाही. त्यावर शीर्षक आणि लेखक तुमच्या पुस्तकाच्या माहितीत लिहिल्याप्रमाणेच आहेत का ते तपासा.`
- **ja** 日本語: `Beuk はアップロードされたカバー画像の文字を読み取れません。タイトルと著者が本の情報どおりの表記になっているか確認してください。`
- **zh-Hans** 简体中文: `Beuk 无法读取上传的封面图片中的文字。请确认封面上的书名和作者与本书信息中的写法一致。`

### `store.ebk.f.coverTextField`

- **en** (source, Claude's): The cover's {field} reads “{cover}”; your book's details say “{book}”.
- **es** Español: `En la cubierta, el {field} dice «{cover}»; los datos de tu libro dicen «{book}».`
- **fr** Français: `Sur la couverture, le {field} indique « {cover} » ; les informations de votre livre disent « {book} ».`
- **de** Deutsch: `Auf dem Umschlag lautet der {field} „{cover}“; die Angaben deines Buchs sagen „{book}“.`
- **it** Italiano: `In copertina il {field} dice «{cover}»; i dati del tuo libro dicono «{book}».`
- **pt** Português: `Na capa, o {field} diz «{cover}»; os dados do seu livro dizem «{book}».`
- **nl** Nederlands: `Op het omslag staat als {field} ‘{cover}’; de gegevens van je boek zeggen ‘{book}’.`
- **pl** Polski: `Na okładce {field} brzmi „{cover}”; dane twojej książki mówią „{book}”.`
- **ru** Русский: `На обложке {field}: «{cover}»; в данных вашей книги: «{book}».`
- **tr** Türkçe: `Kapakta {field} “{cover}” yazıyor; kitabınızın bilgilerinde “{book}” yazıyor.`
- **ar** العربية: `{field} على الغلاف هو «{cover}»؛ وبيانات كتابك تقول «{book}».`
- **hi** हिन्दी: `कवर पर {field} “{cover}” है; आपकी किताब की जानकारी में “{book}” है।`
- **mr** मराठी: `मुखपृष्ठावर {field} “{cover}” आहे; तुमच्या पुस्तकाच्या माहितीत “{book}” आहे.`
- **ja** 日本語: `カバーの{field}は「{cover}」ですが、本の情報では「{book}」です。`
- **zh-Hans** 简体中文: `封面上的{field}是“{cover}”；本书信息中是“{book}”。`

### `store.ebk.f.picLow`

- **en** (source, Claude's): Shown on a full page, these pictures fall below {min} ppi: {list}. KDP's full page at 300 ppi is 1200 × 1800 px, so {min} ppi there is {w} × {h} px.
- **es** Español: `Mostradas a página completa, estas imágenes quedan por debajo de {min} ppp: {list}. La página completa de KDP a 300 ppp mide 1200 × 1800 px, así que {min} ppp equivalen allí a {w} × {h} px.`
- **fr** Français: `Affichées en pleine page, ces images passent sous {min} ppp : {list}. La pleine page de KDP à 300 ppp fait 1200 × 1800 px ; {min} ppp y correspondent donc à {w} × {h} px.`
- **de** Deutsch: `Ganzseitig gezeigt, liegen diese Bilder unter {min} ppi: {list}. KDPs ganze Seite mit 300 ppi misst 1200 × 1800 px, {min} ppi sind dort also {w} × {h} px.`
- **it** Italiano: `Mostrate a piena pagina, queste immagini scendono sotto i {min} ppi: {list}. La piena pagina di KDP a 300 ppi misura 1200 × 1800 px, quindi lì {min} ppi corrispondono a {w} × {h} px.`
- **pt** Português: `Mostradas em página inteira, estas imagens ficam abaixo de {min} ppp: {list}. A página inteira da KDP a 300 ppp tem 1200 × 1800 px, por isso {min} ppp correspondem ali a {w} × {h} px.`
- **nl** Nederlands: `Paginavullend getoond komen deze afbeeldingen onder {min} ppi: {list}. KDP’s volle pagina op 300 ppi is 1200 × 1800 px, dus {min} ppi is daar {w} × {h} px.`
- **pl** Polski: `Pokazane na całej stronie, te obrazy spadają poniżej {min} ppi: {list}. Cała strona KDP w 300 ppi to 1200 × 1800 px, więc {min} ppi to tam {w} × {h} px.`
- **ru** Русский: `На всю страницу эти изображения опускаются ниже {min} ppi: {list}. Полная страница KDP при 300 ppi — 1200 × 1800 px, значит, {min} ppi там — это {w} × {h} px.`
- **tr** Türkçe: `Tam sayfa gösterildiğinde bu resimler {min} ppi'nin altına düşüyor: {list}. KDP'nin 300 ppi'deki tam sayfası 1200 × 1800 px, yani orada {min} ppi {w} × {h} px eder.`
- **ar** العربية: `حين تُعرض هذه الصور بملء الصفحة تنزل دقتها عن {min} ppi: {list}. الصفحة الكاملة لدى KDP بدقة 300 ppi هي 1200 × 1800 px، فدقة {min} ppi هناك تساوي {w} × {h} px.`
- **hi** हिन्दी: `पूरे पेज पर दिखाने पर ये तस्वीरें {min} ppi से नीचे आती हैं: {list}। KDP का 300 ppi पर पूरा पेज 1200 × 1800 px है, इसलिए वहाँ {min} ppi का मतलब {w} × {h} px है।`
- **mr** मराठी: `पूर्ण पानावर दाखवल्यास ही चित्रे {min} ppi च्या खाली येतात: {list}. KDP चे 300 ppi वरचे पूर्ण पान 1200 × 1800 px आहे, म्हणून तिथे {min} ppi म्हणजे {w} × {h} px.`
- **ja** 日本語: `全面表示すると、次の画像は {min} ppi を下回ります：{list}。KDP の 300 ppi の全面は 1200 × 1800 px なので、そこでの {min} ppi は {w} × {h} px です。`
- **zh-Hans** 简体中文: `整页显示时，这些图片低于 {min} ppi：{list}。KDP 在 300 ppi 下的整页为 1200 × 1800 px，因此那里的 {min} ppi 相当于 {w} × {h} px。`

### `store.ebk.f.picLowMaybe`

- **en** (source, Claude's): Beuk can't tell the size these pictures show at, as they don't fill a page; check them in Kindle Previewer: {list}.
- **es** Español: `Beuk no puede saber a qué tamaño se muestran estas imágenes, porque no ocupan una página; compruébalas en Kindle Previewer: {list}.`
- **fr** Français: `Beuk ne peut pas savoir à quelle taille ces images s’affichent, car elles ne remplissent pas une page ; vérifiez-les dans Kindle Previewer : {list}.`
- **de** Deutsch: `Beuk kann nicht sagen, in welcher Größe diese Bilder erscheinen, da sie keine ganze Seite füllen; prüfen Sie sie im Kindle Previewer: {list}.`
- **it** Italiano: `Beuk non può sapere a che dimensione appaiono queste immagini, perché non riempiono una pagina; controllale in Kindle Previewer: {list}.`
- **pt** Português: `O Beuk não consegue saber o tamanho a que estas imagens aparecem, porque não ocupam uma página; verifique-as no Kindle Previewer: {list}.`
- **nl** Nederlands: `Beuk kan niet zien op welk formaat deze afbeeldingen verschijnen, omdat ze geen pagina vullen; controleer ze in Kindle Previewer: {list}.`
- **pl** Polski: `Beuk nie może ustalić, w jakim rozmiarze wyświetlą się te obrazy, bo nie wypełniają strony; sprawdź je w Kindle Previewer: {list}.`
- **ru** Русский: `Beuk не может узнать, в каком размере покажутся эти изображения, так как они не занимают страницу; проверьте их в Kindle Previewer: {list}.`
- **tr** Türkçe: `Beuk bu resimlerin hangi boyutta gösterileceğini bilemez, çünkü bir sayfayı doldurmuyorlar; onları Kindle Previewer'da denetleyin: {list}.`
- **ar** العربية: `لا يستطيع Beuk معرفة الحجم الذي تظهر به هذه الصور، لأنها لا تملأ صفحة؛ افحصها في Kindle Previewer: {list}.`
- **hi** हिन्दी: `Beuk नहीं बता सकता कि ये तस्वीरें किस आकार में दिखेंगी, क्योंकि ये पूरा पेज नहीं भरतीं; इन्हें Kindle Previewer में जाँचें: {list}।`
- **mr** मराठी: `ही चित्रे कोणत्या आकारात दिसतील हे Beuk सांगू शकत नाही, कारण ती पूर्ण पान भरत नाहीत; ती Kindle Previewer मध्ये तपासा: {list}.`
- **ja** 日本語: `これらの画像はページ全体を占めないため、どの大きさで表示されるか Beuk にはわかりません。Kindle Previewer で確認してください: {list}。`
- **zh-Hans** 简体中文: `这些图片没有占满一页，Beuk 无法得知它们以多大尺寸显示；请在 Kindle Previewer 中检查：{list}。`

### `store.ebk.f.picUnread`

- **en** (source, Claude's): Beuk couldn't read the size of these pictures: {list}.
- **es** Español: `Beuk no pudo leer el tamaño de estas imágenes: {list}.`
- **fr** Français: `Beuk n’a pas pu lire la taille de ces images : {list}.`
- **de** Deutsch: `Beuk konnte die Größe dieser Bilder nicht lesen: {list}.`
- **it** Italiano: `Beuk non è riuscito a leggere le dimensioni di queste immagini: {list}.`
- **pt** Português: `O Beuk não conseguiu ler o tamanho destas imagens: {list}.`
- **nl** Nederlands: `Beuk kon het formaat van deze afbeeldingen niet lezen: {list}.`
- **pl** Polski: `Beuk nie mógł odczytać rozmiaru tych obrazów: {list}.`
- **ru** Русский: `Beuk не смог прочитать размер этих изображений: {list}.`
- **tr** Türkçe: `Beuk bu resimlerin boyutunu okuyamadı: {list}.`
- **ar** العربية: `لم يستطع Beuk قراءة مقاس هذه الصور: {list}.`
- **hi** हिन्दी: `Beuk इन तस्वीरों का साइज़ नहीं पढ़ सका: {list}।`
- **mr** मराठी: `Beuk या चित्रांचा आकार वाचू शकला नाही: {list}.`
- **ja** 日本語: `Beuk は次の画像のサイズを読み取れませんでした：{list}。`
- **zh-Hans** 简体中文: `Beuk 无法读取这些图片的尺寸：{list}。`

### `store.ebk.f.picFull`

- **en** (source, Claude's): These full-page pictures are under {w} × {h} px: {list}.
- **es** Español: `Estas imágenes a página completa miden menos de {w} × {h} px: {list}.`
- **fr** Français: `Ces images pleine page font moins de {w} × {h} px : {list}.`
- **de** Deutsch: `Diese ganzseitigen Bilder sind kleiner als {w} × {h} px: {list}.`
- **it** Italiano: `Queste immagini a piena pagina sono più piccole di {w} × {h} px: {list}.`
- **pt** Português: `Estas imagens de página inteira têm menos de {w} × {h} px: {list}.`
- **nl** Nederlands: `Deze paginavullende afbeeldingen zijn kleiner dan {w} × {h} px: {list}.`
- **pl** Polski: `Te obrazy całostronicowe są mniejsze niż {w} × {h} px: {list}.`
- **ru** Русский: `Эти полностраничные изображения меньше {w} × {h} px: {list}.`
- **tr** Türkçe: `Bu tam sayfa resimler {w} × {h} px'den küçük: {list}.`
- **ar** العربية: `هذه الصور بملء الصفحة أصغر من {w} × {h} px: {list}.`
- **hi** हिन्दी: `पूरे पेज की ये तस्वीरें {w} × {h} px से छोटी हैं: {list}।`
- **mr** मराठी: `पूर्ण पानाची ही चित्रे {w} × {h} px पेक्षा लहान आहेत: {list}.`
- **ja** 日本語: `次の全面画像は {w} × {h} px 未満です：{list}。`
- **zh-Hans** 简体中文: `这些整页图片小于 {w} × {h} px：{list}。`

### `store.ebk.f.picSmall`

- **en** (source, Claude's): These pictures are under {w} × {h} px: {list}. If they are photographs, KDP says they may look blurry.
- **es** Español: `Estas imágenes miden menos de {w} × {h} px: {list}. Si son fotografías, KDP dice que pueden verse borrosas.`
- **fr** Français: `Ces images font moins de {w} × {h} px : {list}. S’il s’agit de photographies, KDP dit qu’elles peuvent paraître floues.`
- **de** Deutsch: `Diese Bilder sind kleiner als {w} × {h} px: {list}. Wenn es Fotos sind, können sie laut KDP unscharf wirken.`
- **it** Italiano: `Queste immagini sono più piccole di {w} × {h} px: {list}. Se sono fotografie, KDP dice che possono risultare sfocate.`
- **pt** Português: `Estas imagens têm menos de {w} × {h} px: {list}. Se forem fotografias, a KDP diz que podem ficar desfocadas.`
- **nl** Nederlands: `Deze afbeeldingen zijn kleiner dan {w} × {h} px: {list}. Als het foto’s zijn, kunnen ze volgens KDP wazig worden.`
- **pl** Polski: `Te obrazy są mniejsze niż {w} × {h} px: {list}. Jeśli to zdjęcia, według KDP mogą wyglądać nieostro.`
- **ru** Русский: `Эти изображения меньше {w} × {h} px: {list}. Если это фотографии, по словам KDP, они могут выглядеть размытыми.`
- **tr** Türkçe: `Bu resimler {w} × {h} px'den küçük: {list}. Fotoğrafsa, KDP bulanık görünebileceklerini söylüyor.`
- **ar** العربية: `هذه الصور أصغر من {w} × {h} px: {list}. إن كانت صورًا فوتوغرافية، فتقول KDP إنها قد تبدو ضبابية.`
- **hi** हिन्दी: `ये तस्वीरें {w} × {h} px से छोटी हैं: {list}। अगर ये फ़ोटो हैं, तो KDP कहता है कि ये धुंधली दिख सकती हैं।`
- **mr** मराठी: `ही चित्रे {w} × {h} px पेक्षा लहान आहेत: {list}. ते फोटो असतील तर KDP म्हणते ते धूसर दिसू शकतात.`
- **ja** 日本語: `次の画像は {w} × {h} px 未満です：{list}。写真の場合、ぼやけて見えることがあると KDP は述べています。`
- **zh-Hans** 简体中文: `这些图片小于 {w} × {h} px：{list}。如果是照片，KDP 说可能会显得模糊。`

### `store.ebk.f.picCmyk`

- **en** (source, Claude's): These pictures are saved in CMYK: {list}.
- **es** Español: `Estas imágenes están guardadas en CMYK: {list}.`
- **fr** Français: `Ces images sont enregistrées en CMJN : {list}.`
- **de** Deutsch: `Diese Bilder sind in CMYK gespeichert: {list}.`
- **it** Italiano: `Queste immagini sono salvate in CMYK: {list}.`
- **pt** Português: `Estas imagens estão guardadas em CMYK: {list}.`
- **nl** Nederlands: `Deze afbeeldingen zijn in CMYK opgeslagen: {list}.`
- **pl** Polski: `Te obrazy są zapisane w CMYK: {list}.`
- **ru** Русский: `Эти изображения сохранены в CMYK: {list}.`
- **tr** Türkçe: `Bu resimler CMYK olarak kaydedilmiş: {list}.`
- **ar** العربية: `هذه الصور محفوظة بنمط CMYK: {list}.`
- **hi** हिन्दी: `ये तस्वीरें CMYK में सेव हैं: {list}।`
- **mr** मराठी: `ही चित्रे CMYK मध्ये सेव्ह आहेत: {list}.`
- **ja** 日本語: `次の画像は CMYK で保存されています：{list}。`
- **zh-Hans** 简体中文: `这些图片以 CMYK 保存：{list}。`

### `store.ebk.f.altLen`

- **en** (source, Claude's): Picture descriptions of {max} characters or more, in: {list}.
- **es** Español: `Descripciones de imagen de {max} caracteres o más, en: {list}.`
- **fr** Français: `Descriptions d’image de {max} caractères ou plus, dans : {list}.`
- **de** Deutsch: `Bildbeschreibungen mit {max} oder mehr Zeichen, in: {list}.`
- **it** Italiano: `Descrizioni di immagini di {max} caratteri o più, in: {list}.`
- **pt** Português: `Descrições de imagem com {max} caracteres ou mais, em: {list}.`
- **nl** Nederlands: `Afbeeldingsbeschrijvingen van {max} tekens of meer, in: {list}.`
- **pl** Polski: `Opisy obrazów mające {max} znaków lub więcej, w: {list}.`
- **ru** Русский: `Описания изображений длиной {max} знаков и больше, в: {list}.`
- **tr** Türkçe: `{max} ya da daha fazla karakterli resim açıklamaları, şuralarda: {list}.`
- **ar** العربية: `أوصاف صور من {max} حرفًا أو أكثر، في: {list}.`
- **hi** हिन्दी: `{max} या ज़्यादा अक्षरों वाले तस्वीर विवरण, यहाँ: {list}।`
- **mr** मराठी: `{max} किंवा जास्त अक्षरांची चित्र वर्णने, इथे: {list}.`
- **ja** 日本語: `{max} 文字以上の画像の説明がある場所：{list}。`
- **zh-Hans** 简体中文: `长度达到 {max} 个字符或更多的图片描述，位于：{list}。`

### `store.ebk.f.logicalToc`

- **en** (source, Claude's): This EPUB has neither a navigation table of contents nor an NCX with entries.
- **es** Español: `Este EPUB no tiene ni índice de navegación ni un NCX con entradas.`
- **fr** Français: `Cet EPUB n’a ni table des matières de navigation ni NCX avec des entrées.`
- **de** Deutsch: `Dieses EPUB hat weder ein Navigations-Inhaltsverzeichnis noch ein NCX mit Einträgen.`
- **it** Italiano: `Questo EPUB non ha né un indice di navigazione né un NCX con voci.`
- **pt** Português: `Este EPUB não tem índice de navegação nem um NCX com entradas.`
- **nl** Nederlands: `Deze EPUB heeft geen navigatie-inhoudsopgave en ook geen NCX met items.`
- **pl** Polski: `Ten EPUB nie ma ani nawigacyjnego spisu treści, ani NCX z pozycjami.`
- **ru** Русский: `В этом EPUB нет ни навигационного оглавления, ни NCX с пунктами.`
- **tr** Türkçe: `Bu EPUB'da ne gezinme içindekiler tablosu ne de girdileri olan bir NCX var.`
- **ar** العربية: `ليس في هذا الـ EPUB جدول محتويات للتنقل ولا ملف NCX فيه مداخل.`
- **hi** हिन्दी: `इस EPUB में न नेविगेशन विषय-सूची है, न प्रविष्टियों वाली NCX।`
- **mr** मराठी: `या EPUB मध्ये ना नेव्हिगेशन अनुक्रमणिका आहे, ना नोंदी असलेली NCX.`
- **ja** 日本語: `この EPUB にはナビゲーション目次も、項目のある NCX もありません。`
- **zh-Hans** 简体中文: `这个 EPUB 既没有导航目录，也没有含条目的 NCX。`

### `store.ebk.f.noNcx`

- **en** (source, Claude's): This EPUB has no NCX; its navigation document is its table of contents.
- **es** Español: `Este EPUB no tiene NCX; su documento de navegación es su índice.`
- **fr** Français: `Cet EPUB n’a pas de NCX ; son document de navigation lui sert de table des matières.`
- **de** Deutsch: `Dieses EPUB hat kein NCX; sein Navigationsdokument ist sein Inhaltsverzeichnis.`
- **it** Italiano: `Questo EPUB non ha un NCX; il suo documento di navigazione fa da indice.`
- **pt** Português: `Este EPUB não tem NCX; o seu documento de navegação é o seu índice.`
- **nl** Nederlands: `Deze EPUB heeft geen NCX; het navigatiedocument is de inhoudsopgave.`
- **pl** Polski: `Ten EPUB nie ma NCX; jego dokument nawigacji jest jego spisem treści.`
- **ru** Русский: `В этом EPUB нет NCX; его оглавлением служит документ навигации.`
- **tr** Türkçe: `Bu EPUB'da NCX yok; içindekiler tablosu gezinme belgesidir.`
- **ar** العربية: `ليس في هذا الـ EPUB ملف NCX؛ ووثيقة التنقل فيه هي جدول محتوياته.`
- **hi** हिन्दी: `इस EPUB में NCX नहीं है; इसका नेविगेशन दस्तावेज़ ही इसकी विषय-सूची है।`
- **mr** मराठी: `या EPUB मध्ये NCX नाही; त्याचा नेव्हिगेशन दस्तऐवजच त्याची अनुक्रमणिका आहे.`
- **ja** 日本語: `この EPUB には NCX がありません。ナビゲーション文書が目次の役割を果たします。`
- **zh-Hans** 简体中文: `这个 EPUB 没有 NCX；它的导航文档就是目录。`

### `store.ebk.f.ncxUnread`

- **en** (source, Claude's): Beuk couldn't read the NCX file.
- **es** Español: `Beuk no pudo leer el archivo NCX.`
- **fr** Français: `Beuk n’a pas pu lire le fichier NCX.`
- **de** Deutsch: `Beuk konnte die NCX-Datei nicht lesen.`
- **it** Italiano: `Beuk non è riuscito a leggere il file NCX.`
- **pt** Português: `O Beuk não conseguiu ler o ficheiro NCX.`
- **nl** Nederlands: `Beuk kon het NCX-bestand niet lezen.`
- **pl** Polski: `Beuk nie mógł odczytać pliku NCX.`
- **ru** Русский: `Beuk не смог прочитать файл NCX.`
- **tr** Türkçe: `Beuk NCX dosyasını okuyamadı.`
- **ar** العربية: `لم يستطع Beuk قراءة ملف NCX.`
- **hi** हिन्दी: `Beuk NCX फ़ाइल नहीं पढ़ सका।`
- **mr** मराठी: `Beuk NCX फाइल वाचू शकला नाही.`
- **ja** 日本語: `Beuk は NCX ファイルを読み取れませんでした。`
- **zh-Hans** 简体中文: `Beuk 无法读取 NCX 文件。`

### `store.ebk.f.ncxMissing`

- **en** (source, Claude's): The NCX leaves out: {list}.
- **es** Español: `El NCX omite: {list}.`
- **fr** Français: `Le NCX omet : {list}.`
- **de** Deutsch: `Im NCX fehlt: {list}.`
- **it** Italiano: `L'NCX omette: {list}.`
- **pt** Português: `O NCX omite: {list}.`
- **nl** Nederlands: `De NCX laat weg: {list}.`
- **pl** Polski: `W NCX brakuje: {list}.`
- **ru** Русский: `В NCX пропущено: {list}.`
- **tr** Türkçe: `NCX'te eksik olanlar: {list}.`
- **ar** العربية: `يُغفل ملف NCX: {list}.`
- **hi** हिन्दी: `NCX में छूटे हुए: {list}।`
- **mr** मराठी: `NCX मध्ये सुटलेले: {list}.`
- **ja** 日本語: `NCX に抜けているもの：{list}。`
- **zh-Hans** 简体中文: `NCX 中缺少：{list}。`

### `store.ebk.f.ncxDupes`

- **en** (source, Claude's): The NCX lists twice: {list}.
- **es** Español: `El NCX repite: {list}.`
- **fr** Français: `Le NCX répète : {list}.`
- **de** Deutsch: `Das NCX führt doppelt: {list}.`
- **it** Italiano: `L'NCX elenca due volte: {list}.`
- **pt** Português: `O NCX repete: {list}.`
- **nl** Nederlands: `De NCX noemt dubbel: {list}.`
- **pl** Polski: `NCX podaje dwa razy: {list}.`
- **ru** Русский: `В NCX дважды: {list}.`
- **tr** Türkçe: `NCX'te iki kez geçenler: {list}.`
- **ar** العربية: `يكرر ملف NCX: {list}.`
- **hi** हिन्दी: `NCX में दो बार: {list}।`
- **mr** मराठी: `NCX मध्ये दोनदा: {list}.`
- **ja** 日本語: `NCX で重複しているもの：{list}。`
- **zh-Hans** 简体中文: `NCX 中重复列出：{list}。`

### `store.ebk.f.ncxOrder`

- **en** (source, Claude's): The NCX leaves the book's order at {item}.
- **es** Español: `El NCX se sale del orden del libro en {item}.`
- **fr** Français: `Le NCX quitte l’ordre du livre à {item}.`
- **de** Deutsch: `Das NCX weicht bei {item} von der Reihenfolge des Buchs ab.`
- **it** Italiano: `L'NCX esce dall'ordine del libro a {item}.`
- **pt** Português: `O NCX sai da ordem do livro em {item}.`
- **nl** Nederlands: `De NCX wijkt bij {item} af van de volgorde van het boek.`
- **pl** Polski: `NCX odchodzi od kolejności książki przy: {item}.`
- **ru** Русский: `NCX сбивается с порядка книги на пункте {item}.`
- **tr** Türkçe: `NCX, {item} noktasında kitabın sırasından ayrılıyor.`
- **ar** العربية: `يخرج ملف NCX عن ترتيب الكتاب عند {item}.`
- **hi** हिन्दी: `NCX {item} पर किताब के क्रम से हट जाती है।`
- **mr** मराठी: `NCX {item} पाशी पुस्तकाच्या क्रमापासून दूर जाते.`
- **ja** 日本語: `NCX は {item} で本の順序から外れています。`
- **zh-Hans** 简体中文: `NCX 在 {item} 处偏离了书的顺序。`

### `store.ebk.f.tocDepth`

- **en** (source, Claude's): The table of contents goes {k} levels deep; Kindle supports {max}.
- **es** Español: `El índice tiene {k} niveles; Kindle admite {max}.`
- **fr** Français: `La table des matières descend sur {k} niveaux ; Kindle en prend en charge {max}.`
- **de** Deutsch: `Das Inhaltsverzeichnis reicht {k} Ebenen tief; Kindle unterstützt {max}.`
- **it** Italiano: `L'indice scende di {k} livelli; Kindle ne supporta {max}.`
- **pt** Português: `O índice tem {k} níveis; o Kindle suporta {max}.`
- **nl** Nederlands: `De inhoudsopgave gaat {k} niveaus diep; Kindle ondersteunt er {max}.`
- **pl** Polski: `Spis treści ma poziomów: {k}; Kindle obsługuje {max}.`
- **ru** Русский: `Уровней оглавления: {k}; Kindle поддерживает {max}.`
- **tr** Türkçe: `İçindekiler tablosunun düzey sayısı: {k}; Kindle {max} düzeyi destekler.`
- **ar** العربية: `عدد مستويات جدول المحتويات: {k}؛ ويدعم Kindle {max}.`
- **hi** हिन्दी: `विषय-सूची के स्तर: {k}; Kindle {max} स्तर सँभालता है।`
- **mr** मराठी: `अनुक्रमणिकेचे स्तर: {k}; Kindle {max} स्तर हाताळते.`
- **ja** 日本語: `目次の階層数：{k}。Kindle が対応するのは {max} 階層です。`
- **zh-Hans** 简体中文: `目录层级数：{k}；Kindle 支持 {max} 级。`

### `store.ebk.f.noHtmlToc`

- **en** (source, Claude's): This book has no Contents section, so Beuk puts its navigation document in the reading order as the contents page.
- **es** Español: `Este libro no tiene sección de Índice, así que Beuk pone su documento de navegación en el orden de lectura como página de índice.`
- **fr** Français: `Ce livre n’a pas de section Table des matières ; Beuk place donc son document de navigation dans l’ordre de lecture comme page de table des matières.`
- **de** Deutsch: `Dieses Buch hat keinen Abschnitt Inhalt, daher setzt Beuk sein Navigationsdokument als Inhaltsseite in die Lesereihenfolge.`
- **it** Italiano: `Questo libro non ha una sezione Indice, quindi Beuk mette il documento di navigazione nell'ordine di lettura come pagina dell'indice.`
- **pt** Português: `Este livro não tem secção Índice, por isso o Beuk põe o documento de navegação na ordem de leitura como página de índice.`
- **nl** Nederlands: `Dit boek heeft geen sectie Inhoud, dus Beuk zet zijn navigatiedocument als inhoudspagina in de leesvolgorde.`
- **pl** Polski: `Ta książka nie ma sekcji Spis treści, więc Beuk umieszcza dokument nawigacji w kolejności czytania jako stronę spisu treści.`
- **ru** Русский: `В этой книге нет раздела «Содержание», поэтому Beuk ставит документ навигации в порядок чтения как страницу содержания.`
- **tr** Türkçe: `Bu kitapta İçindekiler bölümü yok, bu yüzden Beuk gezinme belgesini içindekiler sayfası olarak okuma sırasına koyuyor.`
- **ar** العربية: `ليس في هذا الكتاب قسم «المحتويات»، لذا يضع Beuk وثيقة التنقل في ترتيب القراءة صفحةً للمحتويات.`
- **hi** हिन्दी: `इस किताब में विषय-सूची सेक्शन नहीं है, इसलिए Beuk अपना नेविगेशन दस्तावेज़ विषय-सूची पेज के रूप में पढ़ने के क्रम में रखता है।`
- **mr** मराठी: `या पुस्तकात अनुक्रमणिका विभाग नाही, म्हणून Beuk आपला नेव्हिगेशन दस्तऐवज अनुक्रमणिका पान म्हणून वाचनक्रमात ठेवतो.`
- **ja** 日本語: `この本には「目次」セクションがないため、Beuk はナビゲーション文書を目次ページとして読む順序に入れています。`
- **zh-Hans** 简体中文: `这本书没有“目录”部分，因此 Beuk 把导航文档作为目录页放进阅读顺序。`

### `store.ebk.f.noHtmlTocNa`

- **en** (source, Claude's): This book has no Contents page of its own.
- **es** Español: `Este libro no tiene página de índice propia.`
- **fr** Français: `Ce livre n’a pas de page de table des matières à lui.`
- **de** Deutsch: `Dieses Buch hat keine eigene Inhaltsseite.`
- **it** Italiano: `Questo libro non ha una sua pagina dell'indice.`
- **pt** Português: `Este livro não tem página de índice própria.`
- **nl** Nederlands: `Dit boek heeft geen eigen inhoudspagina.`
- **pl** Polski: `Ta książka nie ma własnej strony spisu treści.`
- **ru** Русский: `У этой книги нет собственной страницы содержания.`
- **tr** Türkçe: `Bu kitabın kendine ait bir içindekiler sayfası yok.`
- **ar** العربية: `ليس لهذا الكتاب صفحة محتويات خاصة به.`
- **hi** हिन्दी: `इस किताब का अपना विषय-सूची पेज नहीं है।`
- **mr** मराठी: `या पुस्तकाचे स्वतःचे अनुक्रमणिका पान नाही.`
- **ja** 日本語: `この本には独自の目次ページがありません。`
- **zh-Hans** 简体中文: `这本书没有自己的目录页。`

### `store.ebk.f.tocLate`

- **en** (source, Claude's): The Contents page comes after the first chapter.
- **es** Español: `La página de índice va después del primer capítulo.`
- **fr** Français: `La page de table des matières vient après le premier chapitre.`
- **de** Deutsch: `Die Inhaltsseite kommt nach dem ersten Kapitel.`
- **it** Italiano: `La pagina dell'indice viene dopo il primo capitolo.`
- **pt** Português: `A página de índice vem depois do primeiro capítulo.`
- **nl** Nederlands: `De inhoudspagina komt na het eerste hoofdstuk.`
- **pl** Polski: `Strona spisu treści jest po pierwszym rozdziale.`
- **ru** Русский: `Страница содержания идёт после первой главы.`
- **tr** Türkçe: `İçindekiler sayfası ilk bölümden sonra geliyor.`
- **ar** العربية: `صفحة المحتويات تأتي بعد الفصل الأول.`
- **hi** हिन्दी: `विषय-सूची पेज पहले अध्याय के बाद आता है।`
- **mr** मराठी: `अनुक्रमणिका पान पहिल्या प्रकरणानंतर येते.`
- **ja** 日本語: `目次ページが最初の章より後にあります。`
- **zh-Hans** 简体中文: `目录页位于第一章之后。`

### `store.ebk.f.tocNoLinks`

- **en** (source, Claude's): Entries on the Contents page that are not links: {k} of {n2}.
- **es** Español: `Entradas de la página de índice que no son enlaces: {k} de {n2}.`
- **fr** Français: `Entrées de la table des matières qui ne sont pas des liens : {k} sur {n2}.`
- **de** Deutsch: `Einträge auf der Inhaltsseite, die keine Links sind: {k} von {n2}.`
- **it** Italiano: `Voci della pagina dell'indice che non sono link: {k} su {n2}.`
- **pt** Português: `Entradas da página de índice que não são ligações: {k} de {n2}.`
- **nl** Nederlands: `Items op de inhoudspagina die geen link zijn: {k} van {n2}.`
- **pl** Polski: `Pozycje spisu treści, które nie są linkami: {k} z {n2}.`
- **ru** Русский: `Пункты содержания, которые не являются ссылками: {k} из {n2}.`
- **tr** Türkçe: `İçindekiler sayfasında bağlantı olmayan girdiler: {n2} girdiden {k}.`
- **ar** العربية: `مداخل في صفحة المحتويات ليست روابط: {k} من {n2}.`
- **hi** हिन्दी: `विषय-सूची पेज की वे प्रविष्टियाँ जो लिंक नहीं हैं: {n2} में से {k}।`
- **mr** मराठी: `अनुक्रमणिका पानावरील लिंक नसलेल्या नोंदी: {n2} पैकी {k}.`
- **ja** 日本語: `リンクになっていない目次の項目：{n2} 件中 {k} 件。`
- **zh-Hans** 简体中文: `目录页中不是链接的条目：{n2} 条中有 {k} 条。`

### `store.ebk.f.tocTable`

- **en** (source, Claude's): The Contents page is laid out as a table.
- **es** Español: `La página de índice está maquetada como tabla.`
- **fr** Français: `La page de table des matières est mise en forme comme un tableau.`
- **de** Deutsch: `Die Inhaltsseite ist als Tabelle angelegt.`
- **it** Italiano: `La pagina dell'indice è impaginata come tabella.`
- **pt** Português: `A página de índice está paginada como tabela.`
- **nl** Nederlands: `De inhoudspagina is als tabel opgemaakt.`
- **pl** Polski: `Strona spisu treści jest złożona jako tabela.`
- **ru** Русский: `Страница содержания свёрстана таблицей.`
- **tr** Türkçe: `İçindekiler sayfası tablo olarak düzenlenmiş.`
- **ar** العربية: `صفحة المحتويات مصفوفة على هيئة جدول.`
- **hi** हिन्दी: `विषय-सूची पेज टेबल की तरह बना है।`
- **mr** मराठी: `अनुक्रमणिका पान टेबलसारखे मांडले आहे.`
- **ja** 日本語: `目次ページが表として組まれています。`
- **zh-Hans** 简体中文: `目录页以表格排版。`

### `store.ebk.f.tocPageNums`

- **en** (source, Claude's): Entries on the Contents page that end in a page number: {k}.
- **es** Español: `Entradas de la página de índice que terminan en un número de página: {k}.`
- **fr** Français: `Entrées de la table des matières qui finissent par un numéro de page : {k}.`
- **de** Deutsch: `Einträge auf der Inhaltsseite, die auf eine Seitenzahl enden: {k}.`
- **it** Italiano: `Voci della pagina dell'indice che finiscono con un numero di pagina: {k}.`
- **pt** Português: `Entradas da página de índice que acabam num número de página: {k}.`
- **nl** Nederlands: `Items op de inhoudspagina die op een paginanummer eindigen: {k}.`
- **pl** Polski: `Pozycje spisu treści kończące się numerem strony: {k}.`
- **ru** Русский: `Пункты содержания, которые заканчиваются номером страницы: {k}.`
- **tr** Türkçe: `İçindekiler sayfasında sayfa numarasıyla biten girdiler: {k}.`
- **ar** العربية: `مداخل في صفحة المحتويات تنتهي برقم صفحة: {k}.`
- **hi** हिन्दी: `विषय-सूची पेज की वे प्रविष्टियाँ जो पेज नंबर पर ख़त्म होती हैं: {k}।`
- **mr** मराठी: `अनुक्रमणिका पानावरील पान क्रमांकाने संपणाऱ्या नोंदी: {k}.`
- **ja** 日本語: `ページ番号で終わる目次の項目：{k} 件。`
- **zh-Hans** 简体中文: `目录页中以页码结尾的条目：{k} 条。`

### `store.ebk.f.tocIsNav`

- **en** (source, Claude's): The navigation document is also the book's contents page.
- **es** Español: `El documento de navegación es también la página de índice del libro.`
- **fr** Français: `Le document de navigation est aussi la page de table des matières du livre.`
- **de** Deutsch: `Das Navigationsdokument ist zugleich die Inhaltsseite des Buchs.`
- **it** Italiano: `Il documento di navigazione è anche la pagina dell'indice del libro.`
- **pt** Português: `O documento de navegação é também a página de índice do livro.`
- **nl** Nederlands: `Het navigatiedocument is ook de inhoudspagina van het boek.`
- **pl** Polski: `Dokument nawigacji jest zarazem stroną spisu treści książki.`
- **ru** Русский: `Документ навигации одновременно служит страницей содержания книги.`
- **tr** Türkçe: `Gezinme belgesi aynı zamanda kitabın içindekiler sayfası.`
- **ar** العربية: `وثيقة التنقل هي أيضًا صفحة محتويات الكتاب.`
- **hi** हिन्दी: `नेविगेशन दस्तावेज़ ही किताब का विषय-सूची पेज भी है।`
- **mr** मराठी: `नेव्हिगेशन दस्तऐवजच पुस्तकाचे अनुक्रमणिका पानही आहे.`
- **ja** 日本語: `ナビゲーション文書が本の目次ページも兼ねています。`
- **zh-Hans** 简体中文: `导航文档同时也是本书的目录页。`

### `store.ebk.f.tocHiddenCss`

- **en** (source, Claude's): The contents page ({file}) has content set to display: none or hidden: {list}.
- **es** Español: `La página de índice ({file}) tiene contenido con display: none u oculto: {list}.`
- **fr** Français: `La page de table des matières ({file}) contient des éléments en display: none ou masqués : {list}.`
- **de** Deutsch: `Die Inhaltsseite ({file}) hat Inhalte mit display: none oder verborgen: {list}.`
- **it** Italiano: `La pagina dell'indice ({file}) ha contenuti con display: none o nascosti: {list}.`
- **pt** Português: `A página de índice ({file}) tem conteúdo com display: none ou oculto: {list}.`
- **nl** Nederlands: `De inhoudspagina ({file}) heeft inhoud met display: none of verborgen: {list}.`
- **pl** Polski: `Strona spisu treści ({file}) ma treść z display: none lub ukrytą: {list}.`
- **ru** Русский: `На странице содержания ({file}) есть содержимое с display: none или скрытое: {list}.`
- **tr** Türkçe: `İçindekiler sayfasında ({file}) display: none ya da gizli içerik var: {list}.`
- **ar** العربية: `في صفحة المحتويات ({file}) محتوى مضبوط على display: none أو مخفي: {list}.`
- **hi** हिन्दी: `विषय-सूची पेज ({file}) में display: none या छिपाई गई सामग्री है: {list}।`
- **mr** मराठी: `अनुक्रमणिका पानात ({file}) display: none किंवा लपवलेला मजकूर आहे: {list}.`
- **ja** 日本語: `目次ページ（{file}）に display: none または非表示の内容があります：{list}。`
- **zh-Hans** 简体中文: `目录页（{file}）中有设为 display: none 或隐藏的内容：{list}。`

### `store.ebk.f.tocHiddenAttr`

- **en** (source, Claude's): The contents page ({file}) has a part hidden with the HTML hidden attribute: {list}.
- **es** Español: `La página de índice ({file}) tiene una parte oculta con el atributo HTML hidden: {list}.`
- **fr** Français: `La page de table des matières ({file}) a une partie masquée par l’attribut HTML hidden : {list}.`
- **de** Deutsch: `Die Inhaltsseite ({file}) hat einen Teil, der mit dem HTML-Attribut hidden verborgen ist: {list}.`
- **it** Italiano: `La pagina dell'indice ({file}) ha una parte nascosta con l'attributo HTML hidden: {list}.`
- **pt** Português: `A página de índice ({file}) tem uma parte oculta com o atributo HTML hidden: {list}.`
- **nl** Nederlands: `De inhoudspagina ({file}) heeft een deel dat met het HTML-attribuut hidden is verborgen: {list}.`
- **pl** Polski: `Strona spisu treści ({file}) ma część ukrytą atrybutem HTML hidden: {list}.`
- **ru** Русский: `На странице содержания ({file}) есть часть, скрытая атрибутом HTML hidden: {list}.`
- **tr** Türkçe: `İçindekiler sayfasında ({file}) HTML hidden özniteliğiyle gizlenmiş bir bölüm var: {list}.`
- **ar** العربية: `في صفحة المحتويات ({file}) جزء مخفي بالسمة HTML hidden: {list}.`
- **hi** हिन्दी: `विषय-सूची पेज ({file}) का एक हिस्सा HTML hidden एट्रिब्यूट से छिपा है: {list}।`
- **mr** मराठी: `अनुक्रमणिका पानाचा ({file}) एक भाग HTML hidden ॲट्रिब्यूटने लपवलेला आहे: {list}.`
- **ja** 日本語: `目次ページ（{file}）に HTML の hidden 属性で隠された部分があります：{list}。`
- **zh-Hans** 简体中文: `目录页（{file}）中有用 HTML hidden 属性隐藏的部分：{list}。`

### `store.ebk.f.noNav`

- **en** (source, Claude's): This EPUB has no navigation document.
- **es** Español: `Este EPUB no tiene documento de navegación.`
- **fr** Français: `Cet EPUB n’a pas de document de navigation.`
- **de** Deutsch: `Dieses EPUB hat kein Navigationsdokument.`
- **it** Italiano: `Questo EPUB non ha un documento di navigazione.`
- **pt** Português: `Este EPUB não tem documento de navegação.`
- **nl** Nederlands: `Deze EPUB heeft geen navigatiedocument.`
- **pl** Polski: `Ten EPUB nie ma dokumentu nawigacji.`
- **ru** Русский: `В этом EPUB нет документа навигации.`
- **tr** Türkçe: `Bu EPUB'da gezinme belgesi yok.`
- **ar** العربية: `ليس في هذا الـ EPUB وثيقة تنقل.`
- **hi** हिन्दी: `इस EPUB में नेविगेशन दस्तावेज़ नहीं है।`
- **mr** मराठी: `या EPUB मध्ये नेव्हिगेशन दस्तऐवज नाही.`
- **ja** 日本語: `この EPUB にはナビゲーション文書がありません。`
- **zh-Hans** 简体中文: `这个 EPUB 没有导航文档。`

### `store.ebk.f.navName`

- **en** (source, Claude's): Beuk names the navigation document {file}.
- **es** Español: `Beuk llama {file} al documento de navegación.`
- **fr** Français: `Beuk nomme le document de navigation {file}.`
- **de** Deutsch: `Beuk nennt das Navigationsdokument {file}.`
- **it** Italiano: `Beuk chiama {file} il documento di navigazione.`
- **pt** Português: `O Beuk chama {file} ao documento de navegação.`
- **nl** Nederlands: `Beuk noemt het navigatiedocument {file}.`
- **pl** Polski: `Beuk nazywa dokument nawigacji {file}.`
- **ru** Русский: `Beuk называет документ навигации {file}.`
- **tr** Türkçe: `Beuk gezinme belgesine {file} adını veriyor.`
- **ar** العربية: `يسمّي Beuk وثيقة التنقل {file}.`
- **hi** हिन्दी: `Beuk नेविगेशन दस्तावेज़ का नाम {file} रखता है।`
- **mr** मराठी: `Beuk नेव्हिगेशन दस्तऐवजाला {file} हे नाव देतो.`
- **ja** 日本語: `Beuk はナビゲーション文書を {file} という名前にしています。`
- **zh-Hans** 简体中文: `Beuk 将导航文档命名为 {file}。`

### `store.ebk.f.cssIn`

- **en** (source, Claude's): The stylesheet, as your book uses it: {list}.
- **es** Español: `La hoja de estilos, tal como la usa tu libro: {list}.`
- **fr** Français: `La feuille de style, telle que votre livre l’utilise : {list}.`
- **de** Deutsch: `Das Stylesheet, so wie dein Buch es nutzt: {list}.`
- **it** Italiano: `Il foglio di stile, come lo usa il tuo libro: {list}.`
- **pt** Português: `A folha de estilos, tal como o seu livro a usa: {list}.`
- **nl** Nederlands: `De stylesheet, zoals je boek hem gebruikt: {list}.`
- **pl** Polski: `Arkusz stylów, tak jak używa go twoja książka: {list}.`
- **ru** Русский: `Таблица стилей в том виде, как её использует ваша книга: {list}.`
- **tr** Türkçe: `Kitabınızın kullandığı haliyle stil sayfası: {list}.`
- **ar** العربية: `ورقة الأنماط كما يستعملها كتابك: {list}.`
- **hi** हिन्दी: `स्टाइलशीट, जैसे आपकी किताब उसे इस्तेमाल करती है: {list}।`
- **mr** मराठी: `स्टाइलशीट, तुमचे पुस्तक ती जशी वापरते तशी: {list}.`
- **ja** 日本語: `本で使われている形でのスタイルシート：{list}。`
- **zh-Hans** 简体中文: `按本书实际使用的样式表：{list}。`

### `store.ebk.f.alignForced`

- **en** (source, Claude's): Body text set right or centred: {list}.
- **es** Español: `Texto principal alineado a la derecha o centrado: {list}.`
- **fr** Français: `Texte courant aligné à droite ou centré : {list}.`
- **de** Deutsch: `Fließtext rechtsbündig oder zentriert: {list}.`
- **it** Italiano: `Testo allineato a destra o centrato: {list}.`
- **pt** Português: `Texto principal alinhado à direita ou centrado: {list}.`
- **nl** Nederlands: `Lopende tekst rechts uitgelijnd of gecentreerd: {list}.`
- **pl** Polski: `Tekst główny wyrównany do prawej lub wyśrodkowany: {list}.`
- **ru** Русский: `Основной текст выровнен вправо или по центру: {list}.`
- **tr** Türkçe: `Sağa ya da ortaya hizalanmış gövde metni: {list}.`
- **ar** العربية: `نص أساسي محاذى إلى اليمين أو في الوسط: {list}.`
- **hi** हिन्दी: `दाएँ या बीच में अलाइन मुख्य टेक्स्ट: {list}।`
- **mr** मराठी: `उजवीकडे किंवा मध्यभागी मांडलेला मुख्य मजकूर: {list}.`
- **ja** 日本語: `右揃えまたは中央揃えの本文：{list}。`
- **zh-Hans** 简体中文: `右对齐或居中的正文：{list}。`

### `store.ebk.f.alignHeadings`

- **en** (source, Claude's): Headings with no alignment of their own: {list}.
- **es** Español: `Encabezados sin alineación propia: {list}.`
- **fr** Français: `Titres sans alignement propre : {list}.`
- **de** Deutsch: `Überschriften ohne eigene Ausrichtung: {list}.`
- **it** Italiano: `Titoli senza un allineamento proprio: {list}.`
- **pt** Português: `Títulos sem alinhamento próprio: {list}.`
- **nl** Nederlands: `Koppen zonder eigen uitlijning: {list}.`
- **pl** Polski: `Nagłówki bez własnego wyrównania: {list}.`
- **ru** Русский: `Заголовки без собственного выравнивания: {list}.`
- **tr** Türkçe: `Kendi hizalaması olmayan başlıklar: {list}.`
- **ar** العربية: `عناوين بلا محاذاة خاصة بها: {list}.`
- **hi** हिन्दी: `बिना अपने अलाइनमेंट वाले शीर्षक: {list}।`
- **mr** मराठी: `स्वतःची मांडणी नसलेली शीर्षके: {list}.`
- **ja** 日本語: `独自の揃えがない見出し：{list}。`
- **zh-Hans** 简体中文: `没有自己对齐方式的标题：{list}。`

### `store.ebk.f.unitsFixed`

- **en** (source, Claude's): Sizes in points or pixels: {list}.
- **es** Español: `Tamaños en puntos o píxeles: {list}.`
- **fr** Français: `Tailles en points ou en pixels : {list}.`
- **de** Deutsch: `Größen in Punkt oder Pixel: {list}.`
- **it** Italiano: `Misure in punti o pixel: {list}.`
- **pt** Português: `Tamanhos em pontos ou píxeis: {list}.`
- **nl** Nederlands: `Maten in punten of pixels: {list}.`
- **pl** Polski: `Rozmiary w punktach lub pikselach: {list}.`
- **ru** Русский: `Размеры в пунктах или пикселях: {list}.`
- **tr** Türkçe: `Punto ya da piksel cinsinden boyutlar: {list}.`
- **ar** العربية: `مقاسات بالنقاط أو البكسلات: {list}.`
- **hi** हिन्दी: `पॉइंट या पिक्सल में साइज़: {list}।`
- **mr** मराठी: `पॉइंट किंवा पिक्सेलमधील आकार: {list}.`
- **ja** 日本語: `ポイントまたはピクセルで指定したサイズ：{list}。`
- **zh-Hans** 简体中文: `以磅或像素指定的尺寸：{list}。`

### `store.ebk.f.unitsMargins`

- **en** (source, Claude's): Body text with side margins: {list}.
- **es** Español: `Texto principal con márgenes laterales: {list}.`
- **fr** Français: `Texte courant avec des marges latérales : {list}.`
- **de** Deutsch: `Fließtext mit seitlichen Rändern: {list}.`
- **it** Italiano: `Testo con margini laterali: {list}.`
- **pt** Português: `Texto principal com margens laterais: {list}.`
- **nl** Nederlands: `Lopende tekst met zijmarges: {list}.`
- **pl** Polski: `Tekst główny z marginesami bocznymi: {list}.`
- **ru** Русский: `Основной текст с боковыми полями: {list}.`
- **tr** Türkçe: `Yan kenar boşluğu olan gövde metni: {list}.`
- **ar** العربية: `نص أساسي بهوامش جانبية: {list}.`
- **hi** हिन्दी: `बगल के हाशियों वाला मुख्य टेक्स्ट: {list}।`
- **mr** मराठी: `बाजूचे समास असलेला मुख्य मजकूर: {list}.`
- **ja** 日本語: `左右に余白のある本文：{list}。`
- **zh-Hans** 简体中文: `带左右边距的正文：{list}。`

### `store.ebk.f.noBodyText`

- **en** (source, Claude's): This book has no body text yet.
- **es** Español: `Este libro aún no tiene texto principal.`
- **fr** Français: `Ce livre n’a pas encore de texte courant.`
- **de** Deutsch: `Dieses Buch hat noch keinen Fließtext.`
- **it** Italiano: `Questo libro non ha ancora testo.`
- **pt** Português: `Este livro ainda não tem texto principal.`
- **nl** Nederlands: `Dit boek heeft nog geen lopende tekst.`
- **pl** Polski: `Ta książka nie ma jeszcze tekstu głównego.`
- **ru** Русский: `В этой книге ещё нет основного текста.`
- **tr** Türkçe: `Bu kitapta henüz gövde metni yok.`
- **ar** العربية: `ليس في هذا الكتاب نص أساسي بعد.`
- **hi** हिन्दी: `इस किताब में अभी मुख्य टेक्स्ट नहीं है।`
- **mr** मराठी: `या पुस्तकात अजून मुख्य मजकूर नाही.`
- **ja** 日本語: `この本にはまだ本文がありません。`
- **zh-Hans** 简体中文: `这本书还没有正文。`

### `store.ebk.f.bodyStyle`

- **en** (source, Claude's): {pct}% of the body text is bold, italic, underlined or a link.
- **es** Español: `El {pct} % del texto principal está en negrita, cursiva, subrayado o es un enlace.`
- **fr** Français: `{pct} % du texte courant est en gras, en italique, souligné ou en lien.`
- **de** Deutsch: `{pct} % des Fließtexts sind fett, kursiv, unterstrichen oder ein Link.`
- **it** Italiano: `Il {pct}% del testo è in grassetto, corsivo, sottolineato o è un link.`
- **pt** Português: `{pct}% do texto principal está a negrito, itálico, sublinhado ou é uma ligação.`
- **nl** Nederlands: `{pct}% van de lopende tekst is vet, cursief, onderstreept of een link.`
- **pl** Polski: `{pct}% tekstu głównego jest pogrubione, kursywą, podkreślone lub jest linkiem.`
- **ru** Русский: `{pct} % основного текста набрано жирным, курсивом, подчёркнуто или является ссылкой.`
- **tr** Türkçe: `Gövde metninin %{pct} kadarı kalın, italik, altı çizili ya da bağlantı.`
- **ar** العربية: `{pct}% من النص الأساسي عريض أو مائل أو مسطّر أو رابط.`
- **hi** हिन्दी: `मुख्य टेक्स्ट का {pct}% बोल्ड, इटैलिक, रेखांकित या लिंक है।`
- **mr** मराठी: `मुख्य मजकुरापैकी {pct}% ठळक, तिरका, अधोरेखित किंवा लिंक आहे.`
- **ja** 日本語: `本文の {pct}% が太字、斜体、下線、またはリンクです。`
- **zh-Hans** 简体中文: `{pct}% 的正文为加粗、斜体、下划线或链接。`

### `store.ebk.f.pageNums`

- **en** (source, Claude's): Paragraphs that read as page numbers: {list}.
- **es** Español: `Párrafos que parecen números de página: {list}.`
- **fr** Français: `Paragraphes qui se lisent comme des numéros de page : {list}.`
- **de** Deutsch: `Absätze, die wie Seitenzahlen aussehen: {list}.`
- **it** Italiano: `Paragrafi che sembrano numeri di pagina: {list}.`
- **pt** Português: `Parágrafos que parecem números de página: {list}.`
- **nl** Nederlands: `Alinea’s die als paginanummer lezen: {list}.`
- **pl** Polski: `Akapity, które wyglądają jak numery stron: {list}.`
- **ru** Русский: `Абзацы, похожие на номера страниц: {list}.`
- **tr** Türkçe: `Sayfa numarası gibi okunan paragraflar: {list}.`
- **ar** العربية: `فقرات تُقرأ كأرقام صفحات: {list}.`
- **hi** हिन्दी: `पेज नंबर जैसे पढ़ने वाले पैराग्राफ़: {list}।`
- **mr** मराठी: `पान क्रमांकासारखे वाचणारे परिच्छेद: {list}.`
- **ja** 日本語: `ページ番号のように読める段落：{list}。`
- **zh-Hans** 简体中文: `看起来像页码的段落：{list}。`

### `store.ebk.f.pageNumsMaybe`

- **en** (source, Claude's): Paragraphs that are only a number: {list}. If they are page numbers carried over from a print file, take them out: KDP calls in-line page numbers a Critical Issue.
- **es** Español: `Párrafos que son solo un número: {list}. Si son números de página que vienen de un archivo de impresión, quítalos: KDP considera los números de página en el texto un problema crítico.`
- **fr** Français: `Paragraphes qui ne contiennent qu’un nombre : {list}. S’il s’agit de numéros de page repris d’un fichier d’impression, retirez-les : KDP considère les numéros de page dans le texte comme un problème critique.`
- **de** Deutsch: `Absätze, die nur aus einer Zahl bestehen: {list}. Wenn es Seitenzahlen aus einer Druckdatei sind, nimm sie heraus: KDP wertet Seitenzahlen im Text als kritisches Problem.`
- **it** Italiano: `Paragrafi fatti solo di un numero: {list}. Se sono numeri di pagina rimasti da un file di stampa, toglili: KDP considera i numeri di pagina nel testo un problema critico.`
- **pt** Português: `Parágrafos que são só um número: {list}. Se forem números de página vindos de um ficheiro de impressão, retire-os: a KDP considera os números de página no texto um problema crítico.`
- **nl** Nederlands: `Alinea’s die alleen een getal zijn: {list}. Als het paginanummers uit een drukbestand zijn, haal ze weg: KDP noemt paginanummers in de tekst een kritiek probleem.`
- **pl** Polski: `Akapity, które są tylko liczbą: {list}. Jeśli to numery stron przeniesione z pliku do druku, usuń je: KDP uznaje numery stron w tekście za problem krytyczny.`
- **ru** Русский: `Абзацы, состоящие только из числа: {list}. Если это номера страниц из файла для печати, уберите их: KDP считает номера страниц в тексте критической проблемой.`
- **tr** Türkçe: `Yalnızca bir sayıdan oluşan paragraflar: {list}. Bunlar bir baskı dosyasından gelen sayfa numaralarıysa çıkarın: KDP metindeki sayfa numaralarını kritik sorun sayar.`
- **ar** العربية: `فقرات ليست سوى رقم: {list}. إن كانت أرقام صفحات منقولة من ملف طباعة فاحذفها: تعدّ KDP أرقام الصفحات داخل النص مشكلة حرجة.`
- **hi** हिन्दी: `सिर्फ़ एक संख्या वाले पैराग्राफ़: {list}। अगर ये प्रिंट फ़ाइल से आए पेज नंबर हैं, तो इन्हें हटा दें: KDP टेक्स्ट के अंदर पेज नंबर को गंभीर समस्या मानता है।`
- **mr** मराठी: `फक्त एक संख्या असलेले परिच्छेद: {list}. हे प्रिंट फाइलमधून आलेले पान क्रमांक असतील तर काढून टाका: KDP मजकुरातील पान क्रमांकांना गंभीर समस्या मानते.`
- **ja** 日本語: `数字だけの段落：{list}。印刷用ファイルから持ち込まれたページ番号なら削除してください。KDP は本文中のページ番号を重大な問題としています。`
- **zh-Hans** 简体中文: `只有一个数字的段落：{list}。如果这些是从印刷文件带过来的页码，请删除：KDP 将正文中的页码视为严重问题。`

### `store.ebk.f.dupeMislabeled`

- **en** (source, Claude's): Chapters with the same text under different titles: {list}.
- **es** Español: `Capítulos con el mismo texto bajo títulos distintos: {list}.`
- **fr** Français: `Chapitres au même texte sous des titres différents : {list}.`
- **de** Deutsch: `Kapitel mit demselben Text unter verschiedenen Titeln: {list}.`
- **it** Italiano: `Capitoli con lo stesso testo sotto titoli diversi: {list}.`
- **pt** Português: `Capítulos com o mesmo texto sob títulos diferentes: {list}.`
- **nl** Nederlands: `Hoofdstukken met dezelfde tekst onder verschillende titels: {list}.`
- **pl** Polski: `Rozdziały z tym samym tekstem pod różnymi tytułami: {list}.`
- **ru** Русский: `Главы с одинаковым текстом под разными названиями: {list}.`
- **tr** Türkçe: `Farklı başlıklar altında aynı metne sahip bölümler: {list}.`
- **ar** العربية: `فصول لها النص نفسه تحت عناوين مختلفة: {list}.`
- **hi** हिन्दी: `अलग-अलग शीर्षकों के नीचे एक जैसे टेक्स्ट वाले अध्याय: {list}।`
- **mr** मराठी: `वेगवेगळ्या शीर्षकांखाली सारखाच मजकूर असलेली प्रकरणे: {list}.`
- **ja** 日本語: `異なるタイトルで同じ本文を持つ章：{list}。`
- **zh-Hans** 简体中文: `标题不同但正文相同的章节：{list}。`

### `store.ebk.f.dupeChapter`

- **en** (source, Claude's): Chapters with the same text: {list}.
- **es** Español: `Capítulos con el mismo texto: {list}.`
- **fr** Français: `Chapitres au même texte : {list}.`
- **de** Deutsch: `Kapitel mit demselben Text: {list}.`
- **it** Italiano: `Capitoli con lo stesso testo: {list}.`
- **pt** Português: `Capítulos com o mesmo texto: {list}.`
- **nl** Nederlands: `Hoofdstukken met dezelfde tekst: {list}.`
- **pl** Polski: `Rozdziały z tym samym tekstem: {list}.`
- **ru** Русский: `Главы с одинаковым текстом: {list}.`
- **tr** Türkçe: `Aynı metne sahip bölümler: {list}.`
- **ar** العربية: `فصول لها النص نفسه: {list}.`
- **hi** हिन्दी: `एक जैसे टेक्स्ट वाले अध्याय: {list}।`
- **mr** मराठी: `सारखाच मजकूर असलेली प्रकरणे: {list}.`
- **ja** 日本語: `同じ本文を持つ章：{list}。`
- **zh-Hans** 简体中文: `正文相同的章节：{list}。`

### `store.ebk.f.dupeParas`

- **en** (source, Claude's): Long paragraphs that appear more than once: {k}, in {list}.
- **es** Español: `Párrafos largos que aparecen más de una vez: {k}, en {list}.`
- **fr** Français: `Longs paragraphes présents plus d’une fois : {k}, dans {list}.`
- **de** Deutsch: `Lange Absätze, die mehr als einmal vorkommen: {k}, in {list}.`
- **it** Italiano: `Paragrafi lunghi che compaiono più di una volta: {k}, in {list}.`
- **pt** Português: `Parágrafos longos que aparecem mais de uma vez: {k}, em {list}.`
- **nl** Nederlands: `Lange alinea’s die meer dan eens voorkomen: {k}, in {list}.`
- **pl** Polski: `Długie akapity występujące więcej niż raz: {k}, w {list}.`
- **ru** Русский: `Длинные абзацы, которые встречаются больше одного раза: {k}, в {list}.`
- **tr** Türkçe: `Birden çok kez geçen uzun paragraflar: {k}, şuralarda: {list}.`
- **ar** العربية: `فقرات طويلة تتكرر أكثر من مرة: {k}، في {list}.`
- **hi** हिन्दी: `एक से ज़्यादा बार आने वाले लंबे पैराग्राफ़: {k}, यहाँ: {list}।`
- **mr** मराठी: `एकापेक्षा जास्त वेळा आलेले लांब परिच्छेद: {k}, इथे: {list}.`
- **ja** 日本語: `複数回出てくる長い段落：{k} 件、場所：{list}。`
- **zh-Hans** 简体中文: `出现不止一次的长段落：{k} 处，位于 {list}。`

### `store.ebk.f.tabs`

- **en** (source, Claude's): Tab characters in the text: {k}, in {list}.
- **es** Español: `Tabulaciones en el texto: {k}, en {list}.`
- **fr** Français: `Tabulations dans le texte : {k}, dans {list}.`
- **de** Deutsch: `Tabulatorzeichen im Text: {k}, in {list}.`
- **it** Italiano: `Caratteri di tabulazione nel testo: {k}, in {list}.`
- **pt** Português: `Tabulações no texto: {k}, em {list}.`
- **nl** Nederlands: `Tabtekens in de tekst: {k}, in {list}.`
- **pl** Polski: `Znaki tabulacji w tekście: {k}, w {list}.`
- **ru** Русский: `Символы табуляции в тексте: {k}, в {list}.`
- **tr** Türkçe: `Metindeki sekme karakterleri: {k}, şuralarda: {list}.`
- **ar** العربية: `محارف جدولة في النص: {k}، في {list}.`
- **hi** हिन्दी: `टेक्स्ट में टैब अक्षर: {k}, यहाँ: {list}।`
- **mr** मराठी: `मजकुरातील टॅब अक्षरे: {k}, इथे: {list}.`
- **ja** 日本語: `本文中のタブ文字：{k} 個、場所：{list}。`
- **zh-Hans** 简体中文: `正文中的制表符：{k} 个，位于 {list}。`

### `store.ebk.f.noteLinks`

- **en** (source, Claude's): Notes that don't link both ways: {k}, in {list}.
- **es** Español: `Notas que no enlazan en ambos sentidos: {k}, en {list}.`
- **fr** Français: `Notes qui ne sont pas liées dans les deux sens : {k}, dans {list}.`
- **de** Deutsch: `Anmerkungen, die nicht in beide Richtungen verlinkt sind: {k}, in {list}.`
- **it** Italiano: `Note non collegate in entrambi i sensi: {k}, in {list}.`
- **pt** Português: `Notas que não ligam nos dois sentidos: {k}, em {list}.`
- **nl** Nederlands: `Noten die niet in beide richtingen linken: {k}, in {list}.`
- **pl** Polski: `Przypisy niepołączone w obie strony: {k}, w {list}.`
- **ru** Русский: `Примечания без ссылок в обе стороны: {k}, в {list}.`
- **tr** Türkçe: `İki yönlü bağlanmayan notlar: {k}, şuralarda: {list}.`
- **ar** العربية: `حواشٍ غير مرتبطة في الاتجاهين: {k}، في {list}.`
- **hi** हिन्दी: `दोनों ओर से न जुड़े नोट: {k}, यहाँ: {list}।`
- **mr** मराठी: `दोन्ही बाजूंनी न जोडलेल्या टीपा: {k}, इथे: {list}.`
- **ja** 日本語: `双方向にリンクしていない注：{k} 件、場所：{list}。`
- **zh-Hans** 简体中文: `没有双向链接的注释：{k} 条，位于 {list}。`

### `store.ebk.f.twoWay`

- **en** (source, Claude's): Links that aren't footnotes but link both ways: {k}, in {list}.
- **es** Español: `Enlaces que no son notas pero enlazan en ambos sentidos: {k}, en {list}.`
- **fr** Français: `Liens qui ne sont pas des notes mais vont dans les deux sens : {k}, dans {list}.`
- **de** Deutsch: `Links, die keine Fußnoten sind, aber in beide Richtungen verlinken: {k}, in {list}.`
- **it** Italiano: `Link che non sono note ma collegano in entrambi i sensi: {k}, in {list}.`
- **pt** Português: `Ligações que não são notas mas ligam nos dois sentidos: {k}, em {list}.`
- **nl** Nederlands: `Links die geen voetnoot zijn maar in beide richtingen linken: {k}, in {list}.`
- **pl** Polski: `Linki, które nie są przypisami, a łączą w obie strony: {k}, w {list}.`
- **ru** Русский: `Ссылки, которые не сноски, но ведут в обе стороны: {k}, в {list}.`
- **tr** Türkçe: `Dipnot olmadığı hâlde iki yönlü bağlanan bağlantılar: {k}, şuralarda: {list}.`
- **ar** العربية: `روابط ليست حواشي لكنها مرتبطة في الاتجاهين: {k}، في {list}.`
- **hi** हिन्दी: `फ़ुटनोट न होते हुए दोनों ओर जुड़े लिंक: {k}, यहाँ: {list}।`
- **mr** मराठी: `तळटीप नसूनही दोन्ही बाजूंनी जोडलेल्या लिंक: {k}, इथे: {list}.`
- **ja** 日本語: `脚注ではないのに双方向にリンクしているリンク：{k} 件、場所：{list}。`
- **zh-Hans** 简体中文: `不是脚注却双向链接的链接：{k} 个，位于 {list}。`

### `store.ebk.f.storeLinks`

- **en** (source, Claude's): Links to other eBook stores, in: {list}.
- **es** Español: `Enlaces a otras tiendas de libros electrónicos, en: {list}.`
- **fr** Français: `Liens vers d’autres boutiques de livres numériques, dans : {list}.`
- **de** Deutsch: `Links zu anderen E-Book-Shops, in: {list}.`
- **it** Italiano: `Link ad altri store di eBook, in: {list}.`
- **pt** Português: `Ligações para outras lojas de livros eletrónicos, em: {list}.`
- **nl** Nederlands: `Links naar andere e-bookwinkels, in: {list}.`
- **pl** Polski: `Linki do innych sklepów z e-bookami, w: {list}.`
- **ru** Русский: `Ссылки на другие магазины электронных книг, в: {list}.`
- **tr** Türkçe: `Başka e-kitap mağazalarına bağlantılar, şuralarda: {list}.`
- **ar** العربية: `روابط إلى متاجر كتب إلكترونية أخرى، في: {list}.`
- **hi** हिन्दी: `दूसरे ई-बुक स्टोरों के लिंक, यहाँ: {list}।`
- **mr** मराठी: `इतर ई-बुक स्टोअरच्या लिंक, इथे: {list}.`
- **ja** 日本語: `他の電子書籍ストアへのリンクがある場所：{list}。`
- **zh-Hans** 简体中文: `指向其他电子书商店的链接，位于：{list}。`

### `store.ebk.f.matchOpf`

- **en** (source, Claude's): The file's {field} reads “{file}”; your book's details say “{book}”.
- **es** Español: `En el archivo, el {field} dice «{file}»; los datos de tu libro dicen «{book}».`
- **fr** Français: `Dans le fichier, le {field} indique « {file} » ; les informations de votre livre disent « {book} ».`
- **de** Deutsch: `In der Datei lautet der {field} „{file}“; die Angaben deines Buchs sagen „{book}“.`
- **it** Italiano: `Nel file il {field} dice «{file}»; i dati del tuo libro dicono «{book}».`
- **pt** Português: `No ficheiro, o {field} diz «{file}»; os dados do seu livro dizem «{book}».`
- **nl** Nederlands: `In het bestand staat als {field} ‘{file}’; de gegevens van je boek zeggen ‘{book}’.`
- **pl** Polski: `W pliku {field} brzmi „{file}”; dane twojej książki mówią „{book}”.`
- **ru** Русский: `В файле {field}: «{file}»; в данных вашей книги: «{book}».`
- **tr** Türkçe: `Dosyada {field} “{file}” yazıyor; kitabınızın bilgilerinde “{book}” yazıyor.`
- **ar** العربية: `{field} في الملف هو «{file}»؛ وبيانات كتابك تقول «{book}».`
- **hi** हिन्दी: `फ़ाइल में {field} “{file}” है; आपकी किताब की जानकारी में “{book}” है।`
- **mr** मराठी: `फाइलमध्ये {field} “{file}” आहे; तुमच्या पुस्तकाच्या माहितीत “{book}” आहे.`
- **ja** 日本語: `ファイルの{field}は「{file}」ですが、本の情報では「{book}」です。`
- **zh-Hans** 简体中文: `文件中的{field}是“{file}”；本书信息中是“{book}”。`

### `store.ebk.f.matchTitlePage`

- **en** (source, Claude's): The title page doesn't show the {field} from your book's details (“{book}”).
- **es** Español: `La portadilla no muestra el {field} de los datos de tu libro («{book}»).`
- **fr** Français: `La page de titre ne montre pas le {field} des informations de votre livre (« {book} »).`
- **de** Deutsch: `Die Titelseite zeigt den {field} aus den Angaben deines Buchs nicht („{book}“).`
- **it** Italiano: `Il frontespizio non mostra il {field} dei dati del tuo libro («{book}»).`
- **pt** Português: `A página de rosto não mostra o {field} dos dados do seu livro («{book}»).`
- **nl** Nederlands: `De titelpagina toont de {field} uit de gegevens van je boek niet (‘{book}’).`
- **pl** Polski: `Strona tytułowa nie pokazuje pola {field} z danych twojej książki („{book}”).`
- **ru** Русский: `На титульной странице нет поля «{field}» из данных вашей книги («{book}»).`
- **tr** Türkçe: `Başlık sayfası, kitabınızın bilgilerindeki {field} değerini göstermiyor (“{book}”).`
- **ar** العربية: `صفحة العنوان لا تُظهر {field} من بيانات كتابك («{book}»).`
- **hi** हिन्दी: `शीर्षक पेज आपकी किताब की जानकारी का {field} (“{book}”) नहीं दिखाता।`
- **mr** मराठी: `शीर्षक पान तुमच्या पुस्तकाच्या माहितीतील {field} (“{book}”) दाखवत नाही.`
- **ja** 日本語: `扉ページに本の情報の{field}（「{book}」）が表示されていません。`
- **zh-Hans** 简体中文: `书名页没有显示本书信息中的{field}（“{book}”）。`

### `store.ebk.f.a11y`

- **en** (source, Claude's): Beuk's accessibility check found problems: {k} ({list}).
- **es** Español: `La comprobación de accesibilidad de Beuk encontró problemas: {k} ({list}).`
- **fr** Français: `La vérification d’accessibilité de Beuk a trouvé des problèmes : {k} ({list}).`
- **de** Deutsch: `Beuks Barrierefreiheitsprüfung hat Probleme gefunden: {k} ({list}).`
- **it** Italiano: `La verifica di accessibilità di Beuk ha trovato problemi: {k} ({list}).`
- **pt** Português: `A verificação de acessibilidade do Beuk encontrou problemas: {k} ({list}).`
- **nl** Nederlands: `Beuks toegankelijkheidscontrole vond problemen: {k} ({list}).`
- **pl** Polski: `Sprawdzenie dostępności w Beuku znalazło problemy: {k} ({list}).`
- **ru** Русский: `Проверка доступности Beuk нашла проблемы: {k} ({list}).`
- **tr** Türkçe: `Beuk'un erişilebilirlik denetimi sorunlar buldu: {k} ({list}).`
- **ar** العربية: `وجد فحص إمكانية الوصول في Beuk مشكلات: {k} ({list}).`
- **hi** हिन्दी: `Beuk की सुलभता जाँच में समस्याएँ मिलीं: {k} ({list})।`
- **mr** मराठी: `Beuk च्या सुलभता तपासणीत समस्या सापडल्या: {k} ({list}).`
- **ja** 日本語: `Beuk のアクセシビリティ確認で問題が見つかりました：{k} 件（{list}）。`
- **zh-Hans** 简体中文: `Beuk 的无障碍检查发现了问题：{k} 个（{list}）。`

### `store.ebk.f.error`

- **en** (source, Claude's): Beuk's check stopped before it finished: {error}
- **es** Español: `La comprobación de Beuk se detuvo antes de terminar: {error}`
- **fr** Français: `La vérification de Beuk s’est arrêtée avant la fin : {error}`
- **de** Deutsch: `Beuks Prüfung hat vor dem Ende abgebrochen: {error}`
- **it** Italiano: `La verifica di Beuk si è fermata prima della fine: {error}`
- **pt** Português: `A verificação do Beuk parou antes de terminar: {error}`
- **nl** Nederlands: `Beuks controle stopte voordat hij klaar was: {error}`
- **pl** Polski: `Sprawdzenie Beuka zatrzymało się przed końcem: {error}`
- **ru** Русский: `Проверка Beuk остановилась, не завершившись: {error}`
- **tr** Türkçe: `Beuk'un denetimi bitmeden durdu: {error}`
- **ar** العربية: `توقف فحص Beuk قبل أن ينتهي: {error}`
- **hi** हिन्दी: `Beuk की जाँच पूरी होने से पहले रुक गई: {error}`
- **mr** मराठी: `Beuk ची तपासणी पूर्ण होण्याआधी थांबली: {error}`
- **ja** 日本語: `Beuk の確認が途中で止まりました：{error}`
- **zh-Hans** 简体中文: `Beuk 的检查未完成就停止了：{error}`

### `store.ebk.why.frames`

- **en** (source, Claude's): moving GIF
- **es** Español: `GIF animado`
- **fr** Français: `GIF animé`
- **de** Deutsch: `animiertes GIF`
- **it** Italiano: `GIF animata`
- **pt** Português: `GIF animado`
- **nl** Nederlands: `bewegende GIF`
- **pl** Polski: `animowany GIF`
- **ru** Русский: `анимированный GIF`
- **tr** Türkçe: `hareketli GIF`
- **ar** العربية: `GIF متحرك`
- **hi** हिन्दी: `चलती GIF`
- **mr** मराठी: `हलणारी GIF`
- **ja** 日本語: `アニメーション GIF`
- **zh-Hans** 简体中文: `动态 GIF`

### `store.ebk.why.alpha`

- **en** (source, Claude's): transparency
- **es** Español: `transparencia`
- **fr** Français: `transparence`
- **de** Deutsch: `Transparenz`
- **it** Italiano: `trasparenza`
- **pt** Português: `transparência`
- **nl** Nederlands: `transparantie`
- **pl** Polski: `przezroczystość`
- **ru** Русский: `прозрачность`
- **tr** Türkçe: `saydamlık`
- **ar** العربية: `شفافية`
- **hi** हिन्दी: `पारदर्शिता`
- **mr** मराठी: `पारदर्शकता`
- **ja** 日本語: `透過`
- **zh-Hans** 简体中文: `透明`

### `store.ebk.why.shy`

- **en** (source, Claude's): Soft hyphens: {k}, in {list}.
- **es** Español: `Guiones suaves: {k}, en {list}.`
- **fr** Français: `Traits d’union conditionnels : {k}, dans {list}.`
- **de** Deutsch: `Bedingte Trennstriche: {k}, in {list}.`
- **it** Italiano: `Trattini facoltativi: {k}, in {list}.`
- **pt** Português: `Hífenes condicionais: {k}, em {list}.`
- **nl** Nederlands: `Zachte afbreekstreepjes: {k}, in {list}.`
- **pl** Polski: `Miękkie łączniki: {k}, w {list}.`
- **ru** Русский: `Мягкие переносы: {k}, в {list}.`
- **tr** Türkçe: `Yumuşak tireler: {k}, şuralarda: {list}.`
- **ar** العربية: `واصلات لينة: {k}، في {list}.`
- **hi** हिन्दी: `सॉफ़्ट हाइफ़न: {k}, यहाँ: {list}।`
- **mr** मराठी: `सॉफ्ट हायफन: {k}, इथे: {list}.`
- **ja** 日本語: `ソフトハイフン：{k} 個、場所：{list}。`
- **zh-Hans** 简体中文: `软连字符：{k} 个，位于 {list}。`

### `store.ebk.why.fffd`

- **en** (source, Claude's): Replacement characters (�): {k}, in {list}.
- **es** Español: `Caracteres de reemplazo (�): {k}, en {list}.`
- **fr** Français: `Caractères de remplacement (�) : {k}, dans {list}.`
- **de** Deutsch: `Ersatzzeichen (�): {k}, in {list}.`
- **it** Italiano: `Caratteri sostitutivi (�): {k}, in {list}.`
- **pt** Português: `Caracteres de substituição (�): {k}, em {list}.`
- **nl** Nederlands: `Vervangingstekens (�): {k}, in {list}.`
- **pl** Polski: `Znaki zastępcze (�): {k}, w {list}.`
- **ru** Русский: `Символы замены (�): {k}, в {list}.`
- **tr** Türkçe: `Yerine koyma karakterleri (�): {k}, şuralarda: {list}.`
- **ar** العربية: `محارف بديلة (�): {k}، في {list}.`
- **hi** हिन्दी: `बदले हुए अक्षर (�): {k}, यहाँ: {list}।`
- **mr** मराठी: `बदललेली अक्षरे (�): {k}, इथे: {list}.`
- **ja** 日本語: `置換文字（�）：{k} 個、場所：{list}。`
- **zh-Hans** 简体中文: `替换字符（�）：{k} 个，位于 {list}。`

### `store.ebk.why.ctl`

- **en** (source, Claude's): Control characters: {k}, in {list}.
- **es** Español: `Caracteres de control: {k}, en {list}.`
- **fr** Français: `Caractères de contrôle : {k}, dans {list}.`
- **de** Deutsch: `Steuerzeichen: {k}, in {list}.`
- **it** Italiano: `Caratteri di controllo: {k}, in {list}.`
- **pt** Português: `Caracteres de controlo: {k}, em {list}.`
- **nl** Nederlands: `Stuurtekens: {k}, in {list}.`
- **pl** Polski: `Znaki sterujące: {k}, w {list}.`
- **ru** Русский: `Управляющие символы: {k}, в {list}.`
- **tr** Türkçe: `Denetim karakterleri: {k}, şuralarda: {list}.`
- **ar** العربية: `محارف تحكّم: {k}، في {list}.`
- **hi** हिन्दी: `कंट्रोल अक्षर: {k}, यहाँ: {list}।`
- **mr** मराठी: `कंट्रोल अक्षरे: {k}, इथे: {list}.`
- **ja** 日本語: `制御文字：{k} 個、場所：{list}。`
- **zh-Hans** 简体中文: `控制字符：{k} 个，位于 {list}。`

### `store.ebk.why.tags`

- **en** (source, Claude's): HTML tags written as text: {k}, in {list}.
- **es** Español: `Etiquetas HTML escritas como texto: {k}, en {list}.`
- **fr** Français: `Balises HTML écrites en texte : {k}, dans {list}.`
- **de** Deutsch: `Als Text geschriebene HTML-Tags: {k}, in {list}.`
- **it** Italiano: `Tag HTML scritti come testo: {k}, in {list}.`
- **pt** Português: `Etiquetas HTML escritas como texto: {k}, em {list}.`
- **nl** Nederlands: `HTML-tags als tekst geschreven: {k}, in {list}.`
- **pl** Polski: `Znaczniki HTML zapisane jako tekst: {k}, w {list}.`
- **ru** Русский: `Теги HTML, записанные текстом: {k}, в {list}.`
- **tr** Türkçe: `Metin olarak yazılmış HTML etiketleri: {k}, şuralarda: {list}.`
- **ar** العربية: `وسوم HTML مكتوبة نصًّا: {k}، في {list}.`
- **hi** हिन्दी: `टेक्स्ट की तरह लिखे HTML टैग: {k}, यहाँ: {list}।`
- **mr** मराठी: `मजकुरासारखे लिहिलेले HTML टॅग: {k}, इथे: {list}.`
- **ja** 日本語: `文字として書かれた HTML タグ：{k} 個、場所：{list}。`
- **zh-Hans** 简体中文: `以文字形式写出的 HTML 标签：{k} 个，位于 {list}。`

### `store.ebk.tell.formats`

- **en** (source, Claude's): KDP also takes Kindle Create (KPF), Word and other files; Beuk's file is EPUB.
- **es** Español: `KDP también acepta Kindle Create (KPF), Word y otros archivos; el archivo de Beuk es EPUB.`
- **fr** Français: `KDP accepte aussi Kindle Create (KPF), Word et d’autres fichiers ; le fichier de Beuk est un EPUB.`
- **de** Deutsch: `KDP nimmt auch Kindle Create (KPF), Word und andere Dateien an; Beuks Datei ist ein EPUB.`
- **it** Italiano: `KDP accetta anche Kindle Create (KPF), Word e altri file; il file di Beuk è un EPUB.`
- **pt** Português: `A KDP também aceita Kindle Create (KPF), Word e outros ficheiros; o ficheiro do Beuk é EPUB.`
- **nl** Nederlands: `KDP neemt ook Kindle Create (KPF), Word en andere bestanden aan; Beuks bestand is een EPUB.`
- **pl** Polski: `KDP przyjmuje też Kindle Create (KPF), Worda i inne pliki; plik z Beuka to EPUB.`
- **ru** Русский: `KDP принимает также Kindle Create (KPF), Word и другие файлы; файл Beuk — это EPUB.`
- **tr** Türkçe: `KDP Kindle Create (KPF), Word ve başka dosyaları da kabul ediyor; Beuk'un dosyası EPUB.`
- **ar** العربية: `تقبل KDP أيضًا Kindle Create (KPF) وWord وملفات أخرى؛ وملف Beuk هو EPUB.`
- **hi** हिन्दी: `KDP Kindle Create (KPF), Word और दूसरी फ़ाइलें भी लेता है; Beuk की फ़ाइल EPUB है।`
- **mr** मराठी: `KDP Kindle Create (KPF), Word आणि इतर फाइलीही घेते; Beuk ची फाइल EPUB आहे.`
- **ja** 日本語: `KDP は Kindle Create（KPF）、Word などのファイルも受け付けます。Beuk のファイルは EPUB です。`
- **zh-Hans** 简体中文: `KDP 也接受 Kindle Create（KPF）、Word 和其他文件；Beuk 的文件是 EPUB。`

### `store.ebk.tell.quality`

- **en** (source, Claude's): After publishing, KDP flags quality issues by email, and a critical one takes the book off sale until it is fixed.
- **es** Español: `Tras publicar, KDP avisa de los problemas de calidad por correo, y uno crítico retira el libro de la venta hasta que se corrija.`
- **fr** Français: `Après publication, KDP signale les problèmes de qualité par e-mail, et un problème critique retire le livre de la vente jusqu’à sa correction.`
- **de** Deutsch: `Nach der Veröffentlichung meldet KDP Qualitätsprobleme per E-Mail, und ein kritisches nimmt das Buch aus dem Verkauf, bis es behoben ist.`
- **it** Italiano: `Dopo la pubblicazione, KDP segnala i problemi di qualità via e-mail, e uno critico toglie il libro dalla vendita finché non è corretto.`
- **pt** Português: `Depois de publicar, a KDP assinala problemas de qualidade por e-mail, e um problema crítico retira o livro da venda até ser corrigido.`
- **nl** Nederlands: `Na publicatie meldt KDP kwaliteitsproblemen per e-mail, en een kritiek probleem haalt het boek uit de verkoop tot het is opgelost.`
- **pl** Polski: `Po publikacji KDP zgłasza problemy z jakością e-mailem, a problem krytyczny wycofuje książkę ze sprzedaży do czasu poprawki.`
- **ru** Русский: `После публикации KDP сообщает о проблемах качества по почте, а из-за критической проблемы книга снимается с продажи, пока её не исправят.`
- **tr** Türkçe: `Yayımladıktan sonra KDP kalite sorunlarını e-postayla bildirir; kritik bir sorun kitabı düzeltilene kadar satıştan kaldırır.`
- **ar** العربية: `بعد النشر، تُبلغ KDP عن مشكلات الجودة بالبريد، والمشكلة الحرجة تسحب الكتاب من البيع حتى تُصلح.`
- **hi** हिन्दी: `प्रकाशन के बाद KDP क्वालिटी की समस्याएँ ईमेल से बताता है, और कोई गंभीर समस्या किताब को ठीक होने तक बिक्री से हटा देती है।`
- **mr** मराठी: `प्रकाशनानंतर KDP गुणवत्तेच्या समस्या ईमेलने कळवते, आणि एखादी गंभीर समस्या पुस्तक दुरुस्त होईपर्यंत विक्रीतून काढते.`
- **ja** 日本語: `出版後、KDP は品質の問題をメールで知らせ、重大な問題があると修正されるまで本の販売を停止します。`
- **zh-Hans** 简体中文: `出版后，KDP 会通过邮件提示质量问题，严重问题会让书下架，直到修正为止。`

### `store.ebk.tell.spelling`

- **en** (source, Claude's): Run a spelling check before you upload.
- **es** Español: `Pasa un corrector ortográfico antes de subir.`
- **fr** Français: `Lancez une vérification orthographique avant l’envoi.`
- **de** Deutsch: `Lass vor dem Upload eine Rechtschreibprüfung laufen.`
- **it** Italiano: `Fai un controllo ortografico prima di caricare.`
- **pt** Português: `Faça uma verificação ortográfica antes de enviar.`
- **nl** Nederlands: `Doe een spellingcontrole voordat je uploadt.`
- **pl** Polski: `Przed przesłaniem sprawdź pisownię.`
- **ru** Русский: `Перед загрузкой проверьте орфографию.`
- **tr** Türkçe: `Yüklemeden önce yazım denetimi yapın.`
- **ar** العربية: `شغّل تدقيقًا إملائيًا قبل الرفع.`
- **hi** हिन्दी: `अपलोड से पहले वर्तनी जाँच चलाएँ।`
- **mr** मराठी: `अपलोडपूर्वी शुद्धलेखन तपासा.`
- **ja** 日本語: `入稿前にスペルチェックをしてください。`
- **zh-Hans** 简体中文: `上传前请做一次拼写检查。`

### `store.ebk.tell.frontload`

- **en** (source, Claude's): Don't put bonus content ahead of the book itself.
- **es** Español: `No pongas contenido adicional antes del libro en sí.`
- **fr** Français: `Ne placez pas de contenu bonus avant le livre lui-même.`
- **de** Deutsch: `Stell keine Bonusinhalte vor das eigentliche Buch.`
- **it** Italiano: `Non mettere contenuti bonus prima del libro vero e proprio.`
- **pt** Português: `Não ponha conteúdo extra antes do livro propriamente dito.`
- **nl** Nederlands: `Zet geen bonusmateriaal vóór het eigenlijke boek.`
- **pl** Polski: `Nie umieszczaj materiałów dodatkowych przed właściwą książką.`
- **ru** Русский: `Не ставьте бонусные материалы перед самой книгой.`
- **tr** Türkçe: `Ek içerikleri kitabın kendisinden önceye koymayın.`
- **ar** العربية: `لا تضع محتوى إضافيًا قبل الكتاب نفسه.`
- **hi** हिन्दी: `बोनस सामग्री को असली किताब से पहले न रखें।`
- **mr** मराठी: `बोनस मजकूर मूळ पुस्तकाच्या आधी ठेवू नका.`
- **ja** 日本語: `特典コンテンツを本編の前に置かないでください。`
- **zh-Hans** 简体中文: `不要把附赠内容放在正文之前。`

### `store.ebk.tell.review`

- **en** (source, Claude's): Read the whole book through for missing, wrong or repeated content before you upload.
- **es** Español: `Lee el libro entero buscando contenido que falte, esté mal o se repita antes de subir.`
- **fr** Français: `Relisez tout le livre à la recherche de contenu manquant, erroné ou répété avant l’envoi.`
- **de** Deutsch: `Lies das ganze Buch vor dem Upload auf fehlende, falsche oder doppelte Inhalte durch.`
- **it** Italiano: `Rileggi tutto il libro cercando contenuti mancanti, sbagliati o ripetuti prima di caricare.`
- **pt** Português: `Leia o livro inteiro à procura de conteúdo em falta, errado ou repetido antes de enviar.`
- **nl** Nederlands: `Lees het hele boek door op ontbrekende, verkeerde of herhaalde inhoud voordat je uploadt.`
- **pl** Polski: `Przed przesłaniem przeczytaj całą książkę, szukając brakującej, błędnej lub powtórzonej treści.`
- **ru** Русский: `Перед загрузкой прочитайте всю книгу, проверяя, нет ли пропущенного, неверного или повторяющегося текста.`
- **tr** Türkçe: `Yüklemeden önce kitabın tamamını eksik, yanlış ya da yinelenen içerik için okuyun.`
- **ar** العربية: `اقرأ الكتاب كله بحثًا عن محتوى ناقص أو خاطئ أو مكرر قبل الرفع.`
- **hi** हिन्दी: `अपलोड से पहले पूरी किताब पढ़कर देखें कि कुछ छूटा, ग़लत या दोहराया तो नहीं।`
- **mr** मराठी: `अपलोडपूर्वी संपूर्ण पुस्तक वाचून पाहा की काही सुटले, चुकले किंवा पुन्हा आले नाही ना.`
- **ja** 日本語: `入稿前に本全体を読み、抜けや誤り、重複がないか確認してください。`
- **zh-Hans** 简体中文: `上传前通读全书，检查是否有缺漏、错误或重复的内容。`

### `store.ebk.tell.content`

- **en** (source, Claude's): Public-domain and misleading content: KDP's content rules.
- **es** Español: `Dominio público y contenido engañoso: las reglas de contenido de KDP.`
- **fr** Français: `Domaine public et contenu trompeur : les règles de contenu de KDP.`
- **de** Deutsch: `Gemeinfreie und irreführende Inhalte: KDPs Inhaltsregeln.`
- **it** Italiano: `Pubblico dominio e contenuti ingannevoli: le regole di contenuto di KDP.`
- **pt** Português: `Domínio público e conteúdo enganador: as regras de conteúdo da KDP.`
- **nl** Nederlands: `Publiek domein en misleidende inhoud: de inhoudsregels van KDP.`
- **pl** Polski: `Domena publiczna i treści wprowadzające w błąd: zasady treści KDP.`
- **ru** Русский: `Общественное достояние и вводящее в заблуждение содержание: правила KDP о содержании.`
- **tr** Türkçe: `Kamu malı ve yanıltıcı içerik: KDP'nin içerik kuralları.`
- **ar** العربية: `الملك العام والمحتوى المضلّل: قواعد المحتوى لدى KDP.`
- **hi** हिन्दी: `पब्लिक डोमेन और भ्रामक सामग्री: KDP के सामग्री नियम।`
- **mr** मराठी: `सार्वजनिक क्षेत्रातील आणि दिशाभूल करणारा मजकूर: KDP चे मजकूर नियम.`
- **ja** 日本語: `パブリックドメインと誤解を招く内容：KDP のコンテンツルール。`
- **zh-Hans** 简体中文: `公有领域和误导性内容：KDP 的内容规则。`

### `store.ebk.tell.links`

- **en** (source, Claude's): Keep only links that help the reader; KDP may remove links.
- **es** Español: `Deja solo los enlaces que ayuden al lector; KDP puede quitar enlaces.`
- **fr** Français: `Ne gardez que les liens utiles au lecteur ; KDP peut retirer des liens.`
- **de** Deutsch: `Behalte nur Links, die dem Leser helfen; KDP kann Links entfernen.`
- **it** Italiano: `Tieni solo i link utili al lettore; KDP può rimuovere i link.`
- **pt** Português: `Mantenha só as ligações que ajudam o leitor; a KDP pode remover ligações.`
- **nl** Nederlands: `Houd alleen links die de lezer helpen; KDP kan links verwijderen.`
- **pl** Polski: `Zostaw tylko linki pomocne dla czytelnika; KDP może usuwać linki.`
- **ru** Русский: `Оставьте только полезные читателю ссылки; KDP может удалять ссылки.`
- **tr** Türkçe: `Yalnızca okura yardımcı olan bağlantıları bırakın; KDP bağlantıları kaldırabilir.`
- **ar** العربية: `أبقِ فقط الروابط التي تفيد القارئ؛ وقد تحذف KDP روابط.`
- **hi** हिन्दी: `सिर्फ़ वही लिंक रखें जो पाठक के काम आएँ; KDP लिंक हटा सकता है।`
- **mr** मराठी: `वाचकाला उपयोगी असलेल्या लिंकच ठेवा; KDP लिंक काढू शकते.`
- **ja** 日本語: `読者に役立つリンクだけを残してください。KDP はリンクを削除することがあります。`
- **zh-Hans** 简体中文: `只保留对读者有帮助的链接；KDP 可能会删除链接。`

### `store.ebk.tell.coverContent`

- **en** (source, Claude's): The cover must not mention prices or offers, and you must hold the rights to it.
- **es** Español: `La cubierta no debe mencionar precios ni ofertas, y debes tener los derechos sobre ella.`
- **fr** Français: `La couverture ne doit mentionner ni prix ni offre, et vous devez en détenir les droits.`
- **de** Deutsch: `Der Umschlag darf keine Preise oder Angebote nennen, und du musst die Rechte daran haben.`
- **it** Italiano: `La copertina non deve citare prezzi né offerte, e devi averne i diritti.`
- **pt** Português: `A capa não pode referir preços nem promoções, e tem de deter os direitos sobre ela.`
- **nl** Nederlands: `Het omslag mag geen prijzen of aanbiedingen noemen, en jij moet de rechten erop hebben.`
- **pl** Polski: `Okładka nie może wymieniać cen ani promocji, a ty musisz mieć do niej prawa.`
- **ru** Русский: `На обложке не должно быть цен и акций, и права на неё должны быть у вас.`
- **tr** Türkçe: `Kapakta fiyat ya da kampanya geçmemeli ve kapağın hakları sizde olmalı.`
- **ar** العربية: `يجب ألا يذكر الغلاف أسعارًا أو عروضًا، ويجب أن تملك حقوقه.`
- **hi** हिन्दी: `कवर पर दाम या ऑफ़र नहीं होने चाहिए, और उसके अधिकार आपके पास होने चाहिए।`
- **mr** मराठी: `मुखपृष्ठावर किंमत किंवा ऑफर नसावी, आणि त्याचे हक्क तुमच्याकडे असायला हवेत.`
- **ja** 日本語: `カバーに価格やキャンペーンを載せてはならず、カバーの権利を持っている必要があります。`
- **zh-Hans** 简体中文: `封面不得提及价格或优惠，且你必须拥有封面的权利。`

### `store.ebk.tell.images`

- **en** (source, Claude's): Photographs as JPEG, and no pictures in place of text.
- **es** Español: `Fotografías en JPEG, y ninguna imagen en lugar de texto.`
- **fr** Français: `Les photographies en JPEG, et aucune image à la place du texte.`
- **de** Deutsch: `Fotos als JPEG und keine Bilder anstelle von Text.`
- **it** Italiano: `Fotografie in JPEG, e nessuna immagine al posto del testo.`
- **pt** Português: `Fotografias em JPEG, e nenhuma imagem no lugar de texto.`
- **nl** Nederlands: `Foto’s als JPEG, en geen afbeeldingen in plaats van tekst.`
- **pl** Polski: `Zdjęcia w JPEG i żadnych obrazów zamiast tekstu.`
- **ru** Русский: `Фотографии в JPEG, и никаких изображений вместо текста.`
- **tr** Türkçe: `Fotoğraflar JPEG olarak, ve metin yerine resim yok.`
- **ar** العربية: `الصور الفوتوغرافية بصيغة JPEG، ولا صور بدل النص.`
- **hi** हिन्दी: `फ़ोटो JPEG में, और टेक्स्ट की जगह कोई तस्वीर नहीं।`
- **mr** मराठी: `फोटो JPEG मध्ये, आणि मजकुराऐवजी कोणतेही चित्र नको.`
- **ja** 日本語: `写真は JPEG で。文章の代わりに画像を使わないでください。`
- **zh-Hans** 简体中文: `照片用 JPEG，不要用图片代替文字。`

### `store.ebk.tell.fonts`

- **en** (source, Claude's): Readers can switch your fonts off, and the font licences are yours to hold.
- **es** Español: `Los lectores pueden desactivar tus fuentes, y las licencias de las fuentes son cosa tuya.`
- **fr** Français: `Les lecteurs peuvent désactiver vos polices, et les licences des polices vous incombent.`
- **de** Deutsch: `Leser können deine Schriften abschalten, und die Schriftlizenzen liegen bei dir.`
- **it** Italiano: `I lettori possono disattivare i tuoi font, e le licenze dei font spettano a te.`
- **pt** Português: `Os leitores podem desligar os seus tipos de letra, e as licenças dos tipos de letra são da sua responsabilidade.`
- **nl** Nederlands: `Lezers kunnen je lettertypen uitzetten, en de lettertypelicenties zijn jouw verantwoordelijkheid.`
- **pl** Polski: `Czytelnicy mogą wyłączyć twoje fonty, a licencje fontów są twoją sprawą.`
- **ru** Русский: `Читатели могут отключить ваши шрифты, а лицензии на шрифты — ваша забота.`
- **tr** Türkçe: `Okurlar yazı tiplerinizi kapatabilir; yazı tipi lisansları sizin sorumluluğunuzda.`
- **ar** العربية: `يستطيع القراء إيقاف خطوطك، وتراخيص الخطوط مسؤوليتك.`
- **hi** हिन्दी: `पाठक आपके फ़ॉन्ट बंद कर सकते हैं, और फ़ॉन्ट के लाइसेंस आपकी ज़िम्मेदारी हैं।`
- **mr** मराठी: `वाचक तुमचे फॉन्ट बंद करू शकतात, आणि फॉन्टचे परवाने तुमची जबाबदारी आहेत.`
- **ja** 日本語: `読者はあなたのフォントをオフにできます。フォントのライセンスはご自身の責任です。`
- **zh-Hans** 简体中文: `读者可以关闭你的字体，字体授权由你负责。`

### `store.ebk.tell.backgrounds`

- **en** (source, Claude's): Check that the text reads well in every background colour: white, black, mint and sepia.
- **es** Español: `Comprueba que el texto se lea bien con cada color de fondo: blanco, negro, menta y sepia.`
- **fr** Français: `Vérifiez que le texte se lit bien sur chaque couleur de fond : blanc, noir, menthe et sépia.`
- **de** Deutsch: `Prüfe, ob der Text auf jeder Hintergrundfarbe gut lesbar ist: Weiß, Schwarz, Mint und Sepia.`
- **it** Italiano: `Controlla che il testo si legga bene con ogni colore di sfondo: bianco, nero, menta e seppia.`
- **pt** Português: `Confirme que o texto se lê bem em cada cor de fundo: branco, preto, menta e sépia.`
- **nl** Nederlands: `Controleer of de tekst goed leesbaar is op elke achtergrondkleur: wit, zwart, mint en sepia.`
- **pl** Polski: `Sprawdź, czy tekst dobrze się czyta na każdym kolorze tła: białym, czarnym, miętowym i sepii.`
- **ru** Русский: `Проверьте, что текст хорошо читается на каждом цвете фона: белом, чёрном, мятном и сепии.`
- **tr** Türkçe: `Metnin her arka plan renginde iyi okunduğunu denetleyin: beyaz, siyah, nane ve sepya.`
- **ar** العربية: `تحقّق من أن النص يُقرأ جيدًا على كل لون خلفية: الأبيض والأسود والنعناعي والبنّي الداكن.`
- **hi** हिन्दी: `जाँचें कि हर पृष्ठभूमि रंग में टेक्स्ट अच्छे से पढ़ा जाए: सफ़ेद, काला, मिंट और सीपिया।`
- **mr** मराठी: `प्रत्येक पार्श्वभूमी रंगावर मजकूर नीट वाचता येतो का ते तपासा: पांढरा, काळा, मिंट आणि सेपिया.`
- **ja** 日本語: `白、黒、ミント、セピアのどの背景色でも文字が読みやすいか確認してください。`
- **zh-Hans** 简体中文: `检查文字在白色、黑色、薄荷色和棕褐色每种背景色下都清晰易读。`

### `store.ebk.f.alphaPending`

- **en** (source, Claude's): Beuk is still reading whether these PNG pictures have see-through pixels; this line updates by itself: {list}.
- **es** Español: `Beuk aún está comprobando si estas imágenes PNG tienen píxeles transparentes; esta línea se actualiza sola: {list}.`
- **fr** Français: `Beuk vérifie encore si ces images PNG ont des pixels transparents ; cette ligne se met à jour d’elle-même : {list}.`
- **de** Deutsch: `Beuk prüft noch, ob diese PNG-Bilder durchsichtige Pixel haben; diese Zeile aktualisiert sich von selbst: {list}.`
- **it** Italiano: `Beuk sta ancora verificando se queste immagini PNG hanno pixel trasparenti; questa riga si aggiorna da sola: {list}.`
- **pt** Português: `O Beuk ainda está a verificar se estas imagens PNG têm píxeis transparentes; esta linha atualiza-se sozinha: {list}.`
- **nl** Nederlands: `Beuk controleert nog of deze PNG-afbeeldingen doorzichtige pixels hebben; deze regel werkt zichzelf bij: {list}.`
- **pl** Polski: `Beuk wciąż sprawdza, czy te obrazy PNG mają przezroczyste piksele; ten wiersz zaktualizuje się sam: {list}.`
- **ru** Русский: `Beuk ещё проверяет, есть ли в этих PNG-изображениях прозрачные пиксели; эта строка обновится сама: {list}.`
- **tr** Türkçe: `Beuk bu PNG resimlerinde saydam piksel olup olmadığını hâlâ okuyor; bu satır kendiliğinden güncellenir: {list}.`
- **ar** العربية: `ما زال Beuk يفحص ما إذا كانت في صور PNG هذه بكسلات شفافة؛ يتحدّث هذا السطر من تلقاء نفسه: {list}.`
- **hi** हिन्दी: `Beuk अभी पढ़ रहा है कि इन PNG तस्वीरों में पारदर्शी पिक्सेल हैं या नहीं; यह पंक्ति अपने आप अपडेट होगी: {list}।`
- **mr** मराठी: `या PNG चित्रांमध्ये पारदर्शक पिक्सेल आहेत का हे Beuk अजून वाचत आहे; ही ओळ आपोआप अद्ययावत होईल: {list}.`
- **ja** 日本語: `これらの PNG 画像に透明なピクセルがあるか、Beuk はまだ読み取っています。この行は自動で更新されます: {list}。`
- **zh-Hans** 简体中文: `Beuk 仍在读取这些 PNG 图片是否有透明像素；此行会自动更新：{list}。`

### `store.ebk.f.alphaUnread`

- **en** (source, Claude's): Beuk couldn't read whether these PNG pictures have see-through pixels: {list}. Check them in Kindle Previewer.
- **es** Español: `Beuk no pudo leer si estas imágenes PNG tienen píxeles transparentes: {list}. Compruébalas en Kindle Previewer.`
- **fr** Français: `Beuk n’a pas pu lire si ces images PNG ont des pixels transparents : {list}. Vérifiez-les dans Kindle Previewer.`
- **de** Deutsch: `Beuk konnte nicht lesen, ob diese PNG-Bilder durchsichtige Pixel haben: {list}. Prüfen Sie sie im Kindle Previewer.`
- **it** Italiano: `Beuk non è riuscito a leggere se queste immagini PNG hanno pixel trasparenti: {list}. Controllale in Kindle Previewer.`
- **pt** Português: `O Beuk não conseguiu ler se estas imagens PNG têm píxeis transparentes: {list}. Verifique-as no Kindle Previewer.`
- **nl** Nederlands: `Beuk kon niet lezen of deze PNG-afbeeldingen doorzichtige pixels hebben: {list}. Controleer ze in Kindle Previewer.`
- **pl** Polski: `Beuk nie mógł odczytać, czy te obrazy PNG mają przezroczyste piksele: {list}. Sprawdź je w Kindle Previewer.`
- **ru** Русский: `Beuk не смог прочитать, есть ли в этих PNG-изображениях прозрачные пиксели: {list}. Проверьте их в Kindle Previewer.`
- **tr** Türkçe: `Beuk bu PNG resimlerinde saydam piksel olup olmadığını okuyamadı: {list}. Onları Kindle Previewer'da denetleyin.`
- **ar** العربية: `لم يستطع Beuk قراءة ما إذا كانت في صور PNG هذه بكسلات شفافة: {list}. افحصها في Kindle Previewer.`
- **hi** हिन्दी: `Beuk यह नहीं पढ़ सका कि इन PNG तस्वीरों में पारदर्शी पिक्सेल हैं या नहीं: {list}। इन्हें Kindle Previewer में जाँचें।`
- **mr** मराठी: `या PNG चित्रांमध्ये पारदर्शक पिक्सेल आहेत का हे Beuk वाचू शकले नाही: {list}. ती Kindle Previewer मध्ये तपासा.`
- **ja** 日本語: `これらの PNG 画像に透明なピクセルがあるか、Beuk は読み取れませんでした: {list}。Kindle Previewer で確認してください。`
- **zh-Hans** 简体中文: `Beuk 无法读取这些 PNG 图片是否有透明像素：{list}。请在 Kindle Previewer 中检查。`

## 24. Store-ready? for eBooks: KDP follow-up — body style and a Contents page at the end (2 keys, 2026-12-01) — signed off (blanket, 2026-12-01)

> **Status: SIGNED OFF. Blanket sign-off by V, 2026-12-01, not a per-string read.** The drafts are Claude's; no native speaker reviewed them. The "UNSIGNED" and "not approved" wording below is the drafting note as it was written, and is superseded by this line.

V's two rulings of 2026-12-01 on the KDP eBook card (`client/index.html` `BEUK:ebookcheck`). The keys sit beside
section 23's: in `EBOOKCHECK_STRINGS` (English and the 12 packs beside it) right after `store.ebk.f.tocLate`, and for
Hindi and Marathi in the `BEUK:ui-hi-mr` block after the same key. **English is Claude's, for V to confirm in the PR.
All 14 other languages below are drafts written by Claude by hand: not approved, not read by a native speaker.** No
translation service or API was called. The section number may change when another branch's section merges first.

- `store.ebk.f.bodyKp`: the body-text line (kdp-e-77) when the book's CSS sets a body font size or line height. It
  passes on V's Kindle Previewer 4.0.5 check (Enhanced Typesetting): the reader's font and size settings applied over
  a forced body size. `{list}` is the CSS, left as written. It does not say KDP ruled, and does not claim the colour or
  the line height were checked: only the size was observed.
- `store.ebk.f.tocAtEnd`: the "Contents page near the beginning" line (kdp-e-67, recommended) when the book has no
  Contents page of its own, so Kindle shows the navigation list as one, at the end. KPG 5.1's sentence is quoted beside
  it in English, as written, and is not translated.

### `store.ebk.f.bodyKp`

- **en** (source, Claude's): This book's body style sets {list}. Checked in Kindle Previewer 4.0.5 (Enhanced Typesetting): readers' font and size settings apply over this book's body style.
- **es** Español: `El estilo del texto principal de este libro fija {list}. Comprobado en Kindle Previewer 4.0.5 (Enhanced Typesetting): los ajustes de fuente y tamaño del lector se aplican por encima del estilo del texto principal del libro.`
- **fr** Français: `Le style du texte courant de ce livre fixe {list}. Vérifié dans Kindle Previewer 4.0.5 (Enhanced Typesetting) : les réglages de police et de taille du lecteur s’appliquent par-dessus le style du texte courant de ce livre.`
- **de** Deutsch: `Der Fließtextstil dieses Buchs setzt {list}. Geprüft im Kindle Previewer 4.0.5 (Enhanced Typesetting): Schrift- und Größeneinstellungen der Leser gelten über dem Fließtextstil dieses Buchs.`
- **it** Italiano: `Lo stile del testo principale di questo libro imposta {list}. Verificato in Kindle Previewer 4.0.5 (Enhanced Typesetting): le impostazioni di carattere e dimensione del lettore si applicano sopra lo stile del testo principale del libro.`
- **pt** Português: `O estilo do texto principal deste livro define {list}. Verificado no Kindle Previewer 4.0.5 (Enhanced Typesetting): as definições de tipo de letra e tamanho do leitor aplicam-se por cima do estilo do texto principal do livro.`
- **nl** Nederlands: `De stijl van de lopende tekst van dit boek stelt {list} in. Gecontroleerd in Kindle Previewer 4.0.5 (Enhanced Typesetting): de lettertype- en grootte-instellingen van lezers gaan boven de stijl van de lopende tekst van dit boek.`
- **pl** Polski: `Styl tekstu głównego tej książki ustawia {list}. Sprawdzono w Kindle Previewer 4.0.5 (Enhanced Typesetting): ustawienia czcionki i rozmiaru czytelnika mają pierwszeństwo przed stylem tekstu głównego tej książki.`
- **ru** Русский: `Стиль основного текста этой книги задаёт {list}. Проверено в Kindle Previewer 4.0.5 (Enhanced Typesetting): настройки шрифта и размера у читателя применяются поверх стиля основного текста книги.`
- **tr** Türkçe: `Bu kitabın gövde metni stili {list} ayarlıyor. Kindle Previewer 4.0.5'te (Enhanced Typesetting) denetlendi: okurların yazı tipi ve boyut ayarları bu kitabın gövde metni stilinin üzerinde uygulanır.`
- **ar** العربية: `يضبط نمط نص المتن في هذا الكتاب {list}. فُحص في Kindle Previewer 4.0.5 ‏(Enhanced Typesetting): تُطبَّق إعدادات الخط والحجم لدى القرّاء فوق نمط نص المتن في هذا الكتاب.`
- **hi** हिन्दी: `इस किताब के मुख्य पाठ की शैली {list} तय करती है। Kindle Previewer 4.0.5 (Enhanced Typesetting) में जाँचा गया: पाठकों की फ़ॉन्ट और आकार की सेटिंग इस किताब के मुख्य पाठ की शैली के ऊपर लागू होती हैं।`
- **mr** मराठी: `या पुस्तकाच्या मुख्य मजकुराची शैली {list} ठरवते. Kindle Previewer 4.0.5 (Enhanced Typesetting) मध्ये तपासले: वाचकांच्या फॉन्ट आणि आकाराच्या सेटिंग्ज या पुस्तकाच्या मुख्य मजकुराच्या शैलीवर लागू होतात.`
- **ja** 日本語: `この本の本文スタイルは {list} を指定しています。Kindle Previewer 4.0.5（Enhanced Typesetting）で確認済み: 読者のフォントとサイズの設定が、この本の本文スタイルより優先されます。`
- **zh-Hans** 简体中文: `本书的正文样式设置了 {list}。已在 Kindle Previewer 4.0.5（Enhanced Typesetting）中检查：读者的字体和字号设置会覆盖本书的正文样式。`

### `store.ebk.f.tocAtEnd`

- **en** (source, Claude's): This book has no Contents page of its own, so Kindle shows its list of chapters as the Contents page, at the end of the book. Beuk can add a Contents page near the beginning: add Table of Contents from the structure list.
- **es** Español: `Este libro no tiene una página de contenido propia, así que Kindle muestra su lista de capítulos como página de contenido, al final del libro. Beuk puede añadir una página de contenido cerca del principio: añade Tabla de contenido desde la lista de estructura.`
- **fr** Français: `Ce livre n’a pas de page de sommaire à lui, donc Kindle affiche sa liste de chapitres comme sommaire, à la fin du livre. Beuk peut ajouter une page de sommaire près du début : ajoutez Table des matières depuis la liste de structure.`
- **de** Deutsch: `Dieses Buch hat keine eigene Inhaltsseite, daher zeigt Kindle seine Kapitelliste als Inhaltsseite, am Ende des Buchs. Beuk kann eine Inhaltsseite am Anfang hinzufügen: Fügen Sie Inhaltsverzeichnis über die Strukturliste hinzu.`
- **it** Italiano: `Questo libro non ha una propria pagina dell'indice, quindi Kindle mostra il suo elenco dei capitoli come indice, alla fine del libro. Beuk può aggiungere una pagina dell'indice vicino all'inizio: aggiungi Sommario dall'elenco della struttura.`
- **pt** Português: `Este livro não tem uma página de índice própria, por isso o Kindle mostra a sua lista de capítulos como índice, no fim do livro. O Beuk pode acrescentar uma página de índice perto do início: acrescente Índice a partir da lista da estrutura.`
- **nl** Nederlands: `Dit boek heeft geen eigen inhoudspagina, dus toont Kindle de lijst met hoofdstukken als inhoudspagina, aan het einde van het boek. Beuk kan een inhoudspagina vooraan toevoegen: voeg Inhoudsopgave toe vanuit de structuurlijst.`
- **pl** Polski: `Ta książka nie ma własnej strony spisu treści, więc Kindle pokazuje listę rozdziałów jako spis treści, na końcu książki. Beuk może dodać stronę spisu treści blisko początku: dodaj Spis treści z listy struktury.`
- **ru** Русский: `В этой книге нет своей страницы содержания, поэтому Kindle показывает список глав как содержание, в конце книги. Beuk может добавить страницу содержания в начале: добавьте «Оглавление» из списка структуры.`
- **tr** Türkçe: `Bu kitabın kendi İçindekiler sayfası yok, bu yüzden Kindle bölüm listesini İçindekiler sayfası olarak kitabın sonunda gösterir. Beuk başa yakın bir İçindekiler sayfası ekleyebilir: yapı listesinden İçindekiler ekleyin.`
- **ar** العربية: `ليس لهذا الكتاب صفحة محتويات خاصة به، لذا يعرض Kindle قائمة فصوله كصفحة المحتويات في نهاية الكتاب. يستطيع Beuk إضافة صفحة محتويات قرب البداية: أضف «جدول المحتويات» من قائمة البنية.`
- **hi** हिन्दी: `इस किताब का अपना विषय-सूची पेज नहीं है, इसलिए Kindle इसके अध्यायों की सूची को विषय-सूची पेज की तरह, किताब के अंत में दिखाता है। Beuk शुरुआत के पास एक विषय-सूची पेज जोड़ सकता है: संरचना सूची से विषय-सूची जोड़ें।`
- **mr** मराठी: `या पुस्तकाला स्वतःचे अनुक्रमणिका पान नाही, म्हणून Kindle त्याची प्रकरणांची यादी अनुक्रमणिका पान म्हणून पुस्तकाच्या शेवटी दाखवते. Beuk सुरुवातीजवळ अनुक्रमणिका पान जोडू शकते: रचना यादीतून अनुक्रमणिका जोडा.`
- **ja** 日本語: `この本には独自の目次ページがないため、Kindle は章の一覧を目次ページとして本の最後に表示します。Beuk は冒頭近くに目次ページを追加できます。構成リストから「目次」を追加してください。`
- **zh-Hans** 简体中文: `本书没有自己的目录页，因此 Kindle 会把章节列表作为目录页显示在书的末尾。Beuk 可以在开头附近添加目录页：从结构列表中添加“目录”。`

## 25. A blank or placeholder title is flagged (8 keys, 2026-12-01)

V's ruling of 2026-12-01 ("Flag it", `client/index.html` `BEUK:titleflag`): when the book's title is blank or is still the
placeholder Beuk shows for a book with none ("Untitled Book", or the same placeholder in another interface language), the
export warns before an EPUB is built, and Store-ready shows a must-level fail (print, both stores; the KDP eBook card's
"title" line). The keys are in `TITLEFLAG_STRINGS` (English and the 12 packs beside it), and for Hindi and Marathi in the
`BEUK:ui-hi-mr` block after `store.ebk.f.tocAtEnd`. **English is Claude's, for V to confirm in the PR. All 14 other
languages below are UNSIGNED drafts written by Claude by hand: not approved, not read by a native speaker.** No translation service
or API was called. "Project Settings" follows each language's `set.title`; the quote marks follow each language's
`store.ebk.f.matchOpf`. The section number may change when another branch's section merges first.

- `epub.titleNone`, `epub.titlePlaceholder`: the warning toast before the EPUB is built (the store-ready download, "Save
  this EPUB", the box set). They make no claim about any store's rule; the server's own refusal of a blank title is
  unchanged and still follows for the store-ready download.
- `store.c.title.*`: the print report's "Book title" row; `none` and `placeholder` are also the eBook card line's finding.
  `{title}` is the stored text as written.
- `store.ebk.n.title`: the eBook card line's name. The store's own sentences beside it (meta-kdp-01, kdp-e-22) are quoted
  in English, as KDP wrote them, and are not translated.

### `epub.titleNone`

- **en** (source, Claude's): This book has no title. Give it one in Project Settings before you send this EPUB to a store.
- **es** Español: `Este libro no tiene título. Ponle uno en Ajustes del proyecto antes de enviar este EPUB a una tienda.`
- **fr** Français: `Ce livre n’a pas de titre. Donnez-lui-en un dans Réglages du projet avant d’envoyer cet EPUB à une boutique.`
- **de** Deutsch: `Dieses Buch hat keinen Titel. Gib ihm einen in den Projekteinstellungen, bevor du dieses EPUB an einen Shop schickst.`
- **it** Italiano: `Questo libro non ha un titolo. Dagliene uno in Impostazioni del progetto prima di inviare questo EPUB a uno store.`
- **pt** Português: `Este livro não tem título. Dê-lhe um nas Definições do projeto antes de enviar este EPUB para uma loja.`
- **nl** Nederlands: `Dit boek heeft geen titel. Geef het er een in Projectinstellingen voordat je deze EPUB naar een winkel stuurt.`
- **pl** Polski: `Ta książka nie ma tytułu. Nadaj jej tytuł w Ustawieniach projektu, zanim wyślesz ten EPUB do sklepu.`
- **ru** Русский: `У этой книги нет названия. Задайте его в «Настройках проекта», прежде чем отправлять этот EPUB в магазин.`
- **tr** Türkçe: `Bu kitabın başlığı yok. Bu EPUB'u bir mağazaya göndermeden önce Proje ayarları'ndan ona bir başlık verin.`
- **ar** العربية: `ليس لهذا الكتاب عنوان. أعطه عنوانًا في إعدادات المشروع قبل أن ترسل ملف EPUB هذا إلى متجر.`
- **hi** हिन्दी: `इस किताब का कोई शीर्षक नहीं है। यह EPUB किसी स्टोर को भेजने से पहले प्रोजेक्ट सेटिंग्स में इसे एक शीर्षक दें।`
- **mr** मराठी: `या पुस्तकाला शीर्षक नाही. हे EPUB एखाद्या स्टोअरला पाठवण्यापूर्वी प्रोजेक्ट सेटिंग्जमध्ये त्याला शीर्षक द्या.`
- **ja** 日本語: `この本には書名がありません。この EPUB をストアに送る前に、プロジェクト設定で書名を付けてください。`
- **zh-Hans** 简体中文: `这本书没有书名。在把这个 EPUB 发送给书店之前，请在项目设置中为它起一个书名。`

### `epub.titlePlaceholder`

- **en** (source, Claude's): This book's title is “{title}”, the placeholder Beuk shows for a book with no title. Give it its own title in Project Settings before you send this EPUB to a store.
- **es** Español: `El título de este libro es «{title}», el marcador que Beuk muestra para un libro sin título. Ponle su propio título en Ajustes del proyecto antes de enviar este EPUB a una tienda.`
- **fr** Français: `Le titre de ce livre est « {title} », le titre provisoire que Beuk affiche pour un livre sans titre. Donnez-lui son propre titre dans Réglages du projet avant d’envoyer cet EPUB à une boutique.`
- **de** Deutsch: `Der Titel dieses Buchs ist „{title}“, der Platzhalter, den Beuk für ein Buch ohne Titel zeigt. Gib ihm in den Projekteinstellungen seinen eigenen Titel, bevor du dieses EPUB an einen Shop schickst.`
- **it** Italiano: `Il titolo di questo libro è «{title}», il segnaposto che Beuk mostra per un libro senza titolo. Dagli il suo titolo in Impostazioni del progetto prima di inviare questo EPUB a uno store.`
- **pt** Português: `O título deste livro é «{title}», o marcador que o Beuk mostra para um livro sem título. Dê-lhe o seu próprio título nas Definições do projeto antes de enviar este EPUB para uma loja.`
- **nl** Nederlands: `De titel van dit boek is ‘{title}’, de tijdelijke titel die Beuk toont voor een boek zonder titel. Geef het een eigen titel in Projectinstellingen voordat je deze EPUB naar een winkel stuurt.`
- **pl** Polski: `Tytuł tej książki to „{title}”, zastępczy tytuł, który Beuk pokazuje dla książki bez tytułu. Nadaj jej własny tytuł w Ustawieniach projektu, zanim wyślesz ten EPUB do sklepu.`
- **ru** Русский: `Название этой книги — «{title}»: это заглушка, которую Beuk показывает для книги без названия. Задайте ей собственное название в «Настройках проекта», прежде чем отправлять этот EPUB в магазин.`
- **tr** Türkçe: `Bu kitabın başlığı “{title}”; bu, Beuk'un başlığı olmayan bir kitap için gösterdiği yer tutucu. Bu EPUB'u bir mağazaya göndermeden önce Proje ayarları'ndan ona kendi başlığını verin.`
- **ar** العربية: `عنوان هذا الكتاب «{title}»، وهو العنوان المؤقت الذي يعرضه Beuk لكتاب بلا عنوان. أعطه عنوانه الخاص في إعدادات المشروع قبل أن ترسل ملف EPUB هذا إلى متجر.`
- **hi** हिन्दी: `इस किताब का शीर्षक “{title}” है, जो Beuk बिना शीर्षक वाली किताब के लिए दिखाता है। यह EPUB किसी स्टोर को भेजने से पहले प्रोजेक्ट सेटिंग्स में इसे इसका अपना शीर्षक दें।`
- **mr** मराठी: `या पुस्तकाचे शीर्षक “{title}” आहे, जे Beuk शीर्षक नसलेल्या पुस्तकासाठी दाखवते. हे EPUB एखाद्या स्टोअरला पाठवण्यापूर्वी प्रोजेक्ट सेटिंग्जमध्ये त्याला त्याचे स्वतःचे शीर्षक द्या.`
- **ja** 日本語: `この本の書名は「{title}」で、書名のない本に Beuk が表示する仮の書名です。この EPUB をストアに送る前に、プロジェクト設定で本来の書名を付けてください。`
- **zh-Hans** 简体中文: `这本书的书名是“{title}”，这是 Beuk 为没有书名的书显示的占位名称。在把这个 EPUB 发送给书店之前，请在项目设置中为它填写自己的书名。`

### `store.c.title.name`

- **en** (source, Claude's): Book title
- **es** `Título del libro` · **fr** `Titre du livre` · **de** `Buchtitel` · **it** `Titolo del libro` · **pt** `Título do livro` · **nl** `Titel van het boek` · **pl** `Tytuł książki` · **ru** `Название книги` · **tr** `Kitap başlığı` · **ar** `عنوان الكتاب` · **hi** `किताब का शीर्षक` · **mr** `पुस्तकाचे शीर्षक` · **ja** `書名` · **zh-Hans** `书名`

### `store.ebk.n.title`

The same words as `store.c.title.name`, in every language.

- **en** (source, Claude's): Book title
- **es** `Título del libro` · **fr** `Titre du livre` · **de** `Buchtitel` · **it** `Titolo del libro` · **pt** `Título do livro` · **nl** `Titel van het boek` · **pl** `Tytuł książki` · **ru** `Название книги` · **tr** `Kitap başlığı` · **ar** `عنوان الكتاب` · **hi** `किताब का शीर्षक` · **mr** `पुस्तकाचे शीर्षक` · **ja** `書名` · **zh-Hans** `书名`

### `store.c.title.ok`

- **en** (source, Claude's): The book's title is “{title}”.
- **es** `El título del libro es «{title}».` · **fr** `Le titre du livre est « {title} ».` · **de** `Der Titel des Buchs ist „{title}“.` · **it** `Il titolo del libro è «{title}».` · **pt** `O título do livro é «{title}».` · **nl** `De titel van het boek is ‘{title}’.` · **pl** `Tytuł książki to „{title}”.` · **ru** `Название книги — «{title}».` · **tr** `Kitabın başlığı “{title}”.` · **ar** `عنوان الكتاب «{title}».` · **hi** `किताब का शीर्षक “{title}” है।` · **mr** `पुस्तकाचे शीर्षक “{title}” आहे.` · **ja** `本の書名は「{title}」です。` · **zh-Hans** `本书的书名是“{title}”。`

### `store.c.title.none`

- **en** (source, Claude's): This book has no title.
- **es** `Este libro no tiene título.` · **fr** `Ce livre n’a pas de titre.` · **de** `Dieses Buch hat keinen Titel.` · **it** `Questo libro non ha un titolo.` · **pt** `Este livro não tem título.` · **nl** `Dit boek heeft geen titel.` · **pl** `Ta książka nie ma tytułu.` · **ru** `У этой книги нет названия.` · **tr** `Bu kitabın başlığı yok.` · **ar** `ليس لهذا الكتاب عنوان.` · **hi** `इस किताब का कोई शीर्षक नहीं है।` · **mr** `या पुस्तकाला शीर्षक नाही.` · **ja** `この本には書名がありません。` · **zh-Hans** `这本书没有书名。`

### `store.c.title.placeholder`

- **en** (source, Claude's): The title is “{title}”, the placeholder Beuk shows for a book with no title.
- **es** `El título es «{title}», el marcador que Beuk muestra para un libro sin título.`
- **fr** `Le titre est « {title} », le titre provisoire que Beuk affiche pour un livre sans titre.`
- **de** `Der Titel ist „{title}“, der Platzhalter, den Beuk für ein Buch ohne Titel zeigt.`
- **it** `Il titolo è «{title}», il segnaposto che Beuk mostra per un libro senza titolo.`
- **pt** `O título é «{title}», o marcador que o Beuk mostra para um livro sem título.`
- **nl** `De titel is ‘{title}’, de tijdelijke titel die Beuk toont voor een boek zonder titel.`
- **pl** `Tytuł to „{title}”, zastępczy tytuł, który Beuk pokazuje dla książki bez tytułu.`
- **ru** `Название — «{title}»: это заглушка, которую Beuk показывает для книги без названия.`
- **tr** `Başlık “{title}”; bu, Beuk'un başlığı olmayan bir kitap için gösterdiği yer tutucu.`
- **ar** `العنوان «{title}»، وهو العنوان المؤقت الذي يعرضه Beuk لكتاب بلا عنوان.`
- **hi** `शीर्षक “{title}” है, जो Beuk बिना शीर्षक वाली किताब के लिए दिखाता है।`
- **mr** `शीर्षक “{title}” आहे, जे Beuk शीर्षक नसलेल्या पुस्तकासाठी दाखवते.`
- **ja** `書名は「{title}」で、書名のない本に Beuk が表示する仮の書名です。`
- **zh-Hans** `书名是“{title}”，这是 Beuk 为没有书名的书显示的占位名称。`

### `store.c.title.fix`

- **en** (source, Claude's): Give the book its title in Project Settings.
- **es** `Pon el título del libro en Ajustes del proyecto.` · **fr** `Donnez au livre son titre dans Réglages du projet.` · **de** `Gib dem Buch in den Projekteinstellungen seinen Titel.` · **it** `Dai al libro il suo titolo in Impostazioni del progetto.` · **pt** `Dê ao livro o seu título nas Definições do projeto.` · **nl** `Geef het boek zijn titel in Projectinstellingen.` · **pl** `Nadaj książce tytuł w Ustawieniach projektu.` · **ru** `Задайте название книги в «Настройках проекта».` · **tr** `Kitaba Proje ayarları'ndan başlığını verin.` · **ar** `أعطِ الكتاب عنوانه في إعدادات المشروع.` · **hi** `प्रोजेक्ट सेटिंग्स में किताब को उसका शीर्षक दें।` · **mr** `प्रोजेक्ट सेटिंग्जमध्ये पुस्तकाला त्याचे शीर्षक द्या.` · **ja** `プロジェクト設定で本の書名を付けてください。` · **zh-Hans** `请在项目设置中填写本书的书名。`

## 26. The print preflight's clean line says only what was checked (1 key, 2026-12-01)

The preflight's clean summary (`preflight.cleanSub`) says "the page count sits inside KDP's range for this trim". The
preflight checks the page count only against the KDP range Beuk has for the trim (`TRIM_SIZES[].kdp`); for a trim
with none (KDP's custom sizes, a writer's own size, the IngramSpark-only and no-store trims) nothing was checked, so
the line was not true there. `runPrintPreflight` now shows `preflight.cleanSubNoRange` for those trims;
`preflight.cleanSub` is unchanged and still shown where a range was checked. The key sits after `preflight.cleanSub`
in each of the 15 packs. **English is Claude's, for V to confirm in the PR. All 14 other languages below are UNSIGNED
drafts written by Claude by hand: not approved, not read by a native speaker.** Each reuses the words of that
language's `preflight.cleanSub` for the margins and the pictures. No translation service or API was called. The section number may
change when another branch's section merges first. It is not covered by V's sign-off of sections 14 to 24.

### `preflight.cleanSubNoRange`

- **en** (source, Claude's): Margins and gutter sit above the printer minimums for this page count, and every picture carries print resolution at its placed size. The page count was not checked against a store's page range for this trim.
- **es** Español: `Los márgenes y el margen de lomo superan los mínimos de la imprenta para este número de páginas, y cada imagen tiene resolución de imprenta a su tamaño colocado. El número de páginas no se comprobó con el rango de páginas de ninguna tienda para este corte.`
- **fr** Français: `Les marges et la gouttière dépassent les minimums de l’imprimeur pour ce nombre de pages, et chaque image a la résolution d’impression à sa taille placée. Le nombre de pages n’a été comparé à la plage de pages d’aucune boutique pour ce format.`
- **de** Deutsch: `Ränder und Bundsteg liegen über den Mindestwerten der Druckerei für diese Seitenzahl, und jedes Bild trägt Druckauflösung in seiner platzierten Größe. Die Seitenzahl wurde für dieses Format mit keinem Seitenbereich eines Shops abgeglichen.`
- **it** Italiano: `Margini e margine di rilegatura superano i minimi dello stampatore per questo numero di pagine, e ogni immagine ha risoluzione di stampa alla sua dimensione collocata. Il numero di pagine non è stato confrontato con l’intervallo di pagine di alcuno store per questo taglio.`
- **pt** Português: `As margens e a margem de lombada superam os mínimos da gráfica para este número de páginas, e cada imagem tem resolução de impressão ao seu tamanho colocado. O número de páginas não foi comparado com o intervalo de páginas de nenhuma loja para este corte.`
- **nl** Nederlands: `Marges en rugmarge liggen boven de minimums van de drukker voor dit aantal pagina’s, en elke afbeelding draagt drukresolutie op haar geplaatste formaat. Het aantal pagina’s is voor dit formaat niet getoetst aan het paginabereik van een winkel.`
- **pl** Polski: `Marginesy i margines grzbietowy przekraczają minima drukarni dla tej liczby stron, a każdy obraz ma rozdzielczość druku w swoim umieszczonym rozmiarze. Liczby stron nie sprawdzono z zakresem stron żadnego sklepu dla tego formatu.`
- **ru** Русский: `Поля и корешковое поле выше минимумов типографии для этого числа страниц, а каждая картинка несёт печатное разрешение в своём размещённом размере. Число страниц не сверялось с диапазоном страниц какого-либо магазина для этого формата.`
- **tr** Türkçe: `Kenar boşlukları ve cilt payı bu sayfa sayısı için yazıcının minimumlarının üzerinde ve her resim yerleştirildiği boyutta baskı çözünürlüğü taşıyor. Sayfa sayısı bu kesim için hiçbir mağazanın sayfa aralığıyla karşılaştırılmadı.`
- **ar** العربية: `الهوامش وهامش التجليد فوق حدود المطبعة الدنيا لعدد الصفحات هذا، وكل صورة تحمل دقة طباعة بمقاسها الموضوع. لم يُقارَن عدد الصفحات بنطاق صفحات أي متجر لهذا المقاس.`
- **hi** हिन्दी: `हाशिये और बीच का हिस्सा इन पेजों के लिए प्रिंटर की न्यूनतम सीमा से ऊपर हैं, और हर तस्वीर अपने लगाए गए साइज़ पर प्रिंट लायक रेज़ोल्यूशन रखती है। इस ट्रिम के लिए पेज गिनती किसी स्टोर की पेज सीमा से नहीं जाँची गई।`
- **mr** मराठी: `या पानसंख्येसाठी समास आणि गटर प्रिंटरच्या किमान मर्यादेपेक्षा जास्त आहेत, आणि प्रत्येक चित्राला ठेवलेल्या आकारात छपाईचे रिझोल्यूशन आहे. या ट्रिमसाठी पानसंख्या कोणत्याही स्टोअरच्या पानमर्यादेशी तपासली नाही.`
- **ja** 日本語: `余白とノドはこのページ数に対する印刷所の最小値を上回り、すべての絵は置かれた大きさで印刷解像度を備えています。ページ数は、この仕上がりについてどのストアのページ範囲とも照合していません。`
- **zh-Hans** 简体中文: `页边距与订口高于印刷厂对这一页数的最低要求，每张图片在其放置尺寸下都具备印刷分辨率。页数未与任何书店对该开本的页数范围核对。`

## 27. Copy report and Download report (23 keys, 2026-12-01)

V's request of 2026-12-01 ("Need to allow user to copy or download the full export/import reports", `client/index.html`
`BEUK:reportcopy`): every import and export report has "Copy report" and "Download report", giving the same plain text; the
text opens with a header whose labels are these keys. The keys are in `REPORTCOPY_STRINGS` (English and the 12 packs beside it),
and for Hindi and Marathi in the `BEUK:ui-hi-mr` block after `next.neverStored`. **English is Claude's, for V to confirm in the PR.
All 14 other languages below are UNSIGNED drafts written by Claude by hand: not approved, not read by a native speaker.** No
translation service or API was called. Where a language already had the words ("Download report" is each pack's `store.download`;
"Store-ready?", "Print" and "eBook" are each pack's `store.title`, `store.mode.print`, `store.mode.ebook`), the drafts reuse them.
The section number may change when another branch's section merges first.

- `rpt.copy`, `rpt.download`: the two buttons, on every report. `rpt.downloadPage`: the print report's existing HTML download
  (`#btnStoreDownload`, which said "Download report" before), renamed so the store modal does not carry two buttons of one name.
- `rpt.copied`, `rpt.copyRefused`: the toasts after Copy; the refusal offers Download.
- `rpt.h.*`: the header's labels. `rpt.noTitle`, `rpt.noFile`, `rpt.buildUnknown`, `rpt.shelf`: header values Beuk writes when
  there is no title, no file (a print check reads the laid-out book), no build name on the page, or several books (bulk import).
- `rpt.n.*`: each report's name, the text's first line.

### `rpt.copy`

- **en** (source, Claude's): Copy report
- **es** Español: `Copiar el informe`
- **fr** Français: `Copier le rapport`
- **de** Deutsch: `Bericht kopieren`
- **it** Italiano: `Copia il rapporto`
- **pt** Português: `Copiar o relatório`
- **nl** Nederlands: `Rapport kopiëren`
- **pl** Polski: `Kopiuj raport`
- **ru** Русский: `Копировать отчёт`
- **tr** Türkçe: `Raporu kopyala`
- **ar** العربية: `نسخ التقرير`
- **hi** हिन्दी: `रिपोर्ट कॉपी करें`
- **mr** मराठी: `अहवाल कॉपी करा`
- **ja** 日本語: `レポートをコピー`
- **zh-Hans** 简体中文: `复制报告`

### `rpt.download`

- **en** (source, Claude's): Download report
- **es** Español: `Descargar el informe`
- **fr** Français: `Télécharger le rapport`
- **de** Deutsch: `Bericht herunterladen`
- **it** Italiano: `Scarica il rapporto`
- **pt** Português: `Transferir o relatório`
- **nl** Nederlands: `Rapport downloaden`
- **pl** Polski: `Pobierz raport`
- **ru** Русский: `Скачать отчёт`
- **tr** Türkçe: `Raporu indir`
- **ar** العربية: `تنزيل التقرير`
- **hi** हिन्दी: `रिपोर्ट डाउनलोड करें`
- **mr** मराठी: `अहवाल डाउनलोड करा`
- **ja** 日本語: `レポートをダウンロード`
- **zh-Hans** 简体中文: `下载报告`

### `rpt.downloadPage`

- **en** (source, Claude's): Download as a web page
- **es** Español: `Descargar como página web`
- **fr** Français: `Télécharger en page web`
- **de** Deutsch: `Als Webseite herunterladen`
- **it** Italiano: `Scarica come pagina web`
- **pt** Português: `Transferir como página web`
- **nl** Nederlands: `Downloaden als webpagina`
- **pl** Polski: `Pobierz jako stronę internetową`
- **ru** Русский: `Скачать как веб-страницу`
- **tr** Türkçe: `Web sayfası olarak indir`
- **ar** العربية: `التنزيل كصفحة ويب`
- **hi** हिन्दी: `वेब पेज के रूप में डाउनलोड करें`
- **mr** मराठी: `वेब पेज म्हणून डाउनलोड करा`
- **ja** 日本語: `Webページとしてダウンロード`
- **zh-Hans** 简体中文: `下载为网页`

### `rpt.copied`

- **en** (source, Claude's): Report copied
- **es** Español: `Informe copiado`
- **fr** Français: `Rapport copié`
- **de** Deutsch: `Bericht kopiert`
- **it** Italiano: `Rapporto copiato`
- **pt** Português: `Relatório copiado`
- **nl** Nederlands: `Rapport gekopieerd`
- **pl** Polski: `Skopiowano raport`
- **ru** Русский: `Отчёт скопирован`
- **tr** Türkçe: `Rapor kopyalandı`
- **ar** العربية: `نُسخ التقرير`
- **hi** हिन्दी: `रिपोर्ट कॉपी हो गई`
- **mr** मराठी: `अहवाल कॉपी झाला`
- **ja** 日本語: `レポートをコピーしました`
- **zh-Hans** 简体中文: `报告已复制`

### `rpt.copyRefused`

- **en** (source, Claude's): Your browser did not let Beuk copy to the clipboard. Download report saves the same text as a file.
- **es** Español: `Tu navegador no permitió que Beuk copiara al portapapeles. Descargar el informe guarda el mismo texto en un archivo.`
- **fr** Français: `Votre navigateur n’a pas permis à Beuk de copier dans le presse-papiers. Télécharger le rapport enregistre le même texte dans un fichier.`
- **de** Deutsch: `Dein Browser hat Beuk das Kopieren in die Zwischenablage nicht erlaubt. „Bericht herunterladen“ speichert denselben Text als Datei.`
- **it** Italiano: `Il tuo browser non ha permesso a Beuk di copiare negli appunti. Scarica il rapporto salva lo stesso testo in un file.`
- **pt** Português: `O seu navegador não deixou o Beuk copiar para a área de transferência. Transferir o relatório guarda o mesmo texto num ficheiro.`
- **nl** Nederlands: `Je browser liet Beuk niet naar het klembord kopiëren. Met Rapport downloaden bewaar je dezelfde tekst als bestand.`
- **pl** Polski: `Twoja przeglądarka nie pozwoliła Beuk skopiować do schowka. „Pobierz raport” zapisze ten sam tekst w pliku.`
- **ru** Русский: `Браузер не разрешил Beuk скопировать текст в буфер обмена. Кнопка «Скачать отчёт» сохранит тот же текст в файл.`
- **tr** Türkçe: `Tarayıcınız Beuk'un panoya kopyalamasına izin vermedi. Raporu indir aynı metni bir dosyaya kaydeder.`
- **ar** العربية: `لم يسمح متصفحك لـ Beuk بالنسخ إلى الحافظة. يحفظ «تنزيل التقرير» النص نفسه في ملف.`
- **hi** हिन्दी: `आपके ब्राउज़र ने Beuk को क्लिपबोर्ड पर कॉपी नहीं करने दिया। “रिपोर्ट डाउनलोड करें” वही टेक्स्ट एक फ़ाइल में सेव करता है।`
- **mr** मराठी: `तुमच्या ब्राउझरने Beuk ला क्लिपबोर्डवर कॉपी करू दिले नाही. “अहवाल डाउनलोड करा” तोच मजकूर फाइलमध्ये सेव्ह करते.`
- **ja** 日本語: `ブラウザーが Beuk によるクリップボードへのコピーを許可しませんでした。「レポートをダウンロード」で同じテキストをファイルに保存できます。`
- **zh-Hans** 简体中文: `你的浏览器不允许 Beuk 复制到剪贴板。“下载报告”会把同样的文字保存为文件。`

### `rpt.h.book`

- **en** (source, Claude's): Book
- **es** Español: `Libro`
- **fr** Français: `Livre`
- **de** Deutsch: `Buch`
- **it** Italiano: `Libro`
- **pt** Português: `Livro`
- **nl** Nederlands: `Boek`
- **pl** Polski: `Książka`
- **ru** Русский: `Книга`
- **tr** Türkçe: `Kitap`
- **ar** العربية: `الكتاب`
- **hi** हिन्दी: `किताब`
- **mr** मराठी: `पुस्तक`
- **ja** 日本語: `本`
- **zh-Hans** 简体中文: `书`

### `rpt.h.file`

- **en** (source, Claude's): File checked
- **es** Español: `Archivo revisado`
- **fr** Français: `Fichier vérifié`
- **de** Deutsch: `Geprüfte Datei`
- **it** Italiano: `File controllato`
- **pt** Português: `Ficheiro verificado`
- **nl** Nederlands: `Gecontroleerd bestand`
- **pl** Polski: `Sprawdzony plik`
- **ru** Русский: `Проверенный файл`
- **tr** Türkçe: `Denetlenen dosya`
- **ar** العربية: `الملف الذي فُحص`
- **hi** हिन्दी: `जाँची गई फ़ाइल`
- **mr** मराठी: `तपासलेली फाइल`
- **ja** 日本語: `確認したファイル`
- **zh-Hans** 简体中文: `检查的文件`

### `rpt.h.fileImported`

- **en** (source, Claude's): File imported
- **es** Español: `Archivo importado`
- **fr** Français: `Fichier importé`
- **de** Deutsch: `Importierte Datei`
- **it** Italiano: `File importato`
- **pt** Português: `Ficheiro importado`
- **nl** Nederlands: `Geïmporteerd bestand`
- **pl** Polski: `Zaimportowany plik`
- **ru** Русский: `Импортированный файл`
- **tr** Türkçe: `İçe aktarılan dosya`
- **ar** العربية: `الملف المستورد`
- **hi** हिन्दी: `इम्पोर्ट की गई फ़ाइल`
- **mr** मराठी: `इम्पोर्ट केलेली फाइल`
- **ja** 日本語: `取り込んだファイル`
- **zh-Hans** 简体中文: `导入的文件`

### `rpt.h.store`

- **en** (source, Claude's): Store and preset
- **es** Español: `Tienda y ajuste predefinido`
- **fr** Français: `Boutique et préréglage`
- **de** Deutsch: `Shop und Vorgabe`
- **it** Italiano: `Store e preimpostazione`
- **pt** Português: `Loja e predefinição`
- **nl** Nederlands: `Winkel en voorinstelling`
- **pl** Polski: `Sklep i ustawienie`
- **ru** Русский: `Магазин и набор настроек`
- **tr** Türkçe: `Mağaza ve ön ayar`
- **ar** العربية: `المتجر والإعداد المسبق`
- **hi** हिन्दी: `स्टोर और प्रीसेट`
- **mr** मराठी: `स्टोअर आणि प्रीसेट`
- **ja** 日本語: `ストアとプリセット`
- **zh-Hans** 简体中文: `商店与预设`

### `rpt.h.when`

- **en** (source, Claude's): Date and time
- **es** Español: `Fecha y hora`
- **fr** Français: `Date et heure`
- **de** Deutsch: `Datum und Uhrzeit`
- **it** Italiano: `Data e ora`
- **pt** Português: `Data e hora`
- **nl** Nederlands: `Datum en tijd`
- **pl** Polski: `Data i godzina`
- **ru** Русский: `Дата и время`
- **tr** Türkçe: `Tarih ve saat`
- **ar** العربية: `التاريخ والوقت`
- **hi** हिन्दी: `तारीख़ और समय`
- **mr** मराठी: `तारीख आणि वेळ`
- **ja** 日本語: `日時`
- **zh-Hans** 简体中文: `日期和时间`

### `rpt.h.build`

- **en** (source, Claude's): Beuk build
- **es** Español: `Versión de Beuk`
- **fr** Français: `Version de Beuk`
- **de** Deutsch: `Beuk-Version`
- **it** Italiano: `Versione di Beuk`
- **pt** Português: `Versão do Beuk`
- **nl** Nederlands: `Beuk-versie`
- **pl** Polski: `Wersja Beuk`
- **ru** Русский: `Версия Beuk`
- **tr** Türkçe: `Beuk sürümü`
- **ar** العربية: `إصدار Beuk`
- **hi** हिन्दी: `Beuk का बिल्ड`
- **mr** मराठी: `Beuk चा बिल्ड`
- **ja** 日本語: `Beuk のビルド`
- **zh-Hans** 简体中文: `Beuk 版本`

### `rpt.noTitle`

- **en** (source, Claude's): no title yet
- **es** Español: `aún sin título`
- **fr** Français: `pas encore de titre`
- **de** Deutsch: `noch kein Titel`
- **it** Italiano: `ancora senza titolo`
- **pt** Português: `ainda sem título`
- **nl** Nederlands: `nog geen titel`
- **pl** Polski: `jeszcze bez tytułu`
- **ru** Русский: `пока без названия`
- **tr** Türkçe: `henüz başlık yok`
- **ar** العربية: `بلا عنوان بعد`
- **hi** हिन्दी: `अभी कोई शीर्षक नहीं`
- **mr** मराठी: `अजून शीर्षक नाही`
- **ja** 日本語: `書名はまだありません`
- **zh-Hans** 简体中文: `还没有书名`

### `rpt.noFile`

- **en** (source, Claude's): none: this check reads the book as it is laid out for print
- **es** Español: `ninguno: esta comprobación lee el libro tal como se maqueta para imprenta`
- **fr** Français: `aucun : ce contrôle lit le livre tel qu’il est mis en page pour l’impression`
- **de** Deutsch: `keine: diese Prüfung liest das Buch so, wie es für den Druck gesetzt ist`
- **it** Italiano: `nessuno: questo controllo legge il libro come è impaginato per la stampa`
- **pt** Português: `nenhum: esta verificação lê o livro tal como está paginado para impressão`
- **nl** Nederlands: `geen: deze controle leest het boek zoals het voor druk is opgemaakt`
- **pl** Polski: `brak: ta kontrola czyta książkę tak, jak jest złożona do druku`
- **ru** Русский: `нет: эта проверка читает книгу в том виде, в каком она свёрстана для печати`
- **tr** Türkçe: `yok: bu kontrol kitabı baskı için dizildiği hâliyle okur`
- **ar** العربية: `لا يوجد: يقرأ هذا الفحص الكتاب كما هو منسّق للطباعة`
- **hi** हिन्दी: `कोई नहीं: यह जाँच किताब को वैसे पढ़ती है जैसे वह प्रिंट के लिए सजाई गई है`
- **mr** मराठी: `काहीही नाही: ही तपासणी पुस्तक प्रिंटसाठी जसे मांडले आहे तसे वाचते`
- **ja** 日本語: `なし：この確認は印刷用に組まれた本を読みます`
- **zh-Hans** 简体中文: `无：此项检查读取按印刷排版的书`

### `rpt.buildUnknown`

- **en** (source, Claude's): not known: this page does not name its build
- **es** Español: `desconocida: esta página no indica su versión`
- **fr** Français: `inconnue : cette page n’indique pas sa version`
- **de** Deutsch: `unbekannt: diese Seite nennt ihre Version nicht`
- **it** Italiano: `sconosciuta: questa pagina non indica la sua versione`
- **pt** Português: `desconhecida: esta página não indica a sua versão`
- **nl** Nederlands: `onbekend: deze pagina noemt haar versie niet`
- **pl** Polski: `nieznana: ta strona nie podaje swojej wersji`
- **ru** Русский: `неизвестна: эта страница не называет свою версию`
- **tr** Türkçe: `bilinmiyor: bu sayfa sürümünü belirtmiyor`
- **ar** العربية: `غير معروف: لا تذكر هذه الصفحة إصدارها`
- **hi** हिन्दी: `पता नहीं: यह पेज अपना बिल्ड नहीं बताता`
- **mr** मराठी: `माहीत नाही: हे पेज आपला बिल्ड सांगत नाही`
- **ja** 日本語: `不明：このページはビルド名を示していません`
- **zh-Hans** 简体中文: `未知：此页面没有标明它的版本`

### `rpt.shelf`

- **en** (source, Claude's): your shelf (several books)
- **es** Español: `tu estantería (varios libros)`
- **fr** Français: `votre étagère (plusieurs livres)`
- **de** Deutsch: `dein Regal (mehrere Bücher)`
- **it** Italiano: `il tuo scaffale (più libri)`
- **pt** Português: `a sua estante (vários livros)`
- **nl** Nederlands: `je boekenplank (meerdere boeken)`
- **pl** Polski: `twoja półka (kilka książek)`
- **ru** Русский: `ваша полка (несколько книг)`
- **tr** Türkçe: `rafınız (birkaç kitap)`
- **ar** العربية: `رفّك (عدة كتب)`
- **hi** हिन्दी: `आपका शेल्फ़ (कई किताबें)`
- **mr** मराठी: `तुमचे शेल्फ (अनेक पुस्तके)`
- **ja** 日本語: `本棚（複数の本）`
- **zh-Hans** 简体中文: `你的书架（多本书）`

### `rpt.n.import`

- **en** (source, Claude's): Import report
- **es** Español: `Informe de importación`
- **fr** Français: `Rapport d’import`
- **de** Deutsch: `Importbericht`
- **it** Italiano: `Rapporto di importazione`
- **pt** Português: `Relatório de importação`
- **nl** Nederlands: `Importrapport`
- **pl** Polski: `Raport z importu`
- **ru** Русский: `Отчёт об импорте`
- **tr** Türkçe: `İçe aktarma raporu`
- **ar** العربية: `تقرير الاستيراد`
- **hi** हिन्दी: `इम्पोर्ट रिपोर्ट`
- **mr** मराठी: `इम्पोर्ट अहवाल`
- **ja** 日本語: `インポートレポート`
- **zh-Hans** 简体中文: `导入报告`

### `rpt.n.storePrint`

- **en** (source, Claude's): Store-ready? Print
- **es** Español: `¿Listo para la tienda? Impresión`
- **fr** Français: `Prêt pour la boutique ? Impression`
- **de** Deutsch: `Bereit für den Shop? Druck`
- **it** Italiano: `Pronto per lo store? Stampa`
- **pt** Português: `Pronto para a loja? Impressão`
- **nl** Nederlands: `Klaar voor de winkel? Druk`
- **pl** Polski: `Gotowe dla sklepu? Druk`
- **ru** Русский: `Готово для магазина? Печать`
- **tr** Türkçe: `Mağazaya hazır mı? Baskı`
- **ar** العربية: `جاهز للمتجر؟ الطباعة`
- **hi** हिन्दी: `स्टोर के लिए तैयार? प्रिंट`
- **mr** मराठी: `स्टोअरसाठी तयार? प्रिंट`
- **ja** 日本語: `ストア入稿OK？ 印刷`
- **zh-Hans** 简体中文: `可以上架了吗？印刷`

### `rpt.n.storeEbook`

- **en** (source, Claude's): Store-ready? eBook
- **es** Español: `¿Listo para la tienda? Libro electrónico`
- **fr** Français: `Prêt pour la boutique ? Livre numérique`
- **de** Deutsch: `Bereit für den Shop? E-Book`
- **it** Italiano: `Pronto per lo store? eBook`
- **pt** Português: `Pronto para a loja? Livro eletrónico`
- **nl** Nederlands: `Klaar voor de winkel? E-book`
- **pl** Polski: `Gotowe dla sklepu? E-book`
- **ru** Русский: `Готово для магазина? Электронная книга`
- **tr** Türkçe: `Mağazaya hazır mı? E-kitap`
- **ar** العربية: `جاهز للمتجر؟ الكتاب الإلكتروني`
- **hi** हिन्दी: `स्टोर के लिए तैयार? ई-बुक`
- **mr** मराठी: `स्टोअरसाठी तयार? ई-बुक`
- **ja** 日本語: `ストア入稿OK？ 電子書籍`
- **zh-Hans** 简体中文: `可以上架了吗？电子书`

### `rpt.n.epubcheck`

- **en** (source, Claude's): EPUBCheck report
- **es** Español: `Informe de EPUBCheck`
- **fr** Français: `Rapport EPUBCheck`
- **de** Deutsch: `EPUBCheck-Bericht`
- **it** Italiano: `Rapporto EPUBCheck`
- **pt** Português: `Relatório do EPUBCheck`
- **nl** Nederlands: `EPUBCheck-rapport`
- **pl** Polski: `Raport EPUBCheck`
- **ru** Русский: `Отчёт EPUBCheck`
- **tr** Türkçe: `EPUBCheck raporu`
- **ar** العربية: `تقرير EPUBCheck`
- **hi** हिन्दी: `EPUBCheck रिपोर्ट`
- **mr** मराठी: `EPUBCheck अहवाल`
- **ja** 日本語: `EPUBCheck レポート`
- **zh-Hans** 简体中文: `EPUBCheck 报告`

### `rpt.n.preflight`

- **en** (source, Claude's): Print preflight
- **es** Español: `Comprobación previa de imprenta`
- **fr** Français: `Contrôle prépresse`
- **de** Deutsch: `Druckvorstufen-Prüfung`
- **it** Italiano: `Controllo prestampa`
- **pt** Português: `Verificação pré-impressão`
- **nl** Nederlands: `Drukvoorcontrole`
- **pl** Polski: `Kontrola przeddrukowa`
- **ru** Русский: `Предпечатная проверка`
- **tr** Türkçe: `Baskı öncesi kontrol`
- **ar** العربية: `الفحص قبل الطباعة`
- **hi** हिन्दी: `प्रिंट से पहले की जाँच`
- **mr** मराठी: `प्रिंट प्रीफ्लाइट`
- **ja** 日本語: `印刷プリフライト`
- **zh-Hans** 简体中文: `印前检查`

### `rpt.n.validate`

- **en** (source, Claude's): Structural validation
- **es** Español: `Validación estructural`
- **fr** Français: `Validation structurelle`
- **de** Deutsch: `Strukturelle Prüfung`
- **it** Italiano: `Validazione strutturale`
- **pt** Português: `Validação estrutural`
- **nl** Nederlands: `Structurele validatie`
- **pl** Polski: `Walidacja strukturalna`
- **ru** Русский: `Структурная проверка`
- **tr** Türkçe: `Yapısal doğrulama`
- **ar** العربية: `التحقق البنيوي`
- **hi** हिन्दी: `ढाँचे की जाँच`
- **mr** मराठी: `रचनेची तपासणी`
- **ja** 日本語: `構造検証`
- **zh-Hans** 简体中文: `结构验证`

### `rpt.n.a11y`

- **en** (source, Claude's): Accessibility check
- **es** Español: `Comprobación de accesibilidad`
- **fr** Français: `Contrôle d’accessibilité`
- **de** Deutsch: `Prüfung der Barrierefreiheit`
- **it** Italiano: `Controllo di accessibilità`
- **pt** Português: `Verificação de acessibilidade`
- **nl** Nederlands: `Toegankelijkheidscontrole`
- **pl** Polski: `Kontrola dostępności`
- **ru** Русский: `Проверка доступности`
- **tr** Türkçe: `Erişilebilirlik kontrolü`
- **ar** العربية: `فحص إمكانية الوصول`
- **hi** हिन्दी: `सुलभता की जाँच`
- **mr** मराठी: `सुलभतेची तपासणी`
- **ja** 日本語: `アクセシビリティチェック`
- **zh-Hans** 简体中文: `无障碍检查`

### `rpt.n.bulk`

- **en** (source, Claude's): Bulk import
- **es** Español: `Importación masiva`
- **fr** Français: `Import groupé`
- **de** Deutsch: `Massenimport`
- **it** Italiano: `Importazione multipla`
- **pt** Português: `Importação em lote`
- **nl** Nederlands: `Bulkimport`
- **pl** Polski: `Import zbiorczy`
- **ru** Русский: `Массовый импорт`
- **tr** Türkçe: `Toplu içe aktarma`
- **ar** العربية: `الاستيراد الجماعي`
- **hi** हिन्दी: `एक साथ कई इम्पोर्ट`
- **mr** मराठी: `एकत्र इम्पोर्ट`
- **ja** 日本語: `一括インポート`
- **zh-Hans** 简体中文: `批量导入`

## 28. Chapter backdrops on Kindle (3 new keys, 1 changed key, 1 English-only line, 2026-12-01)

V's rulings of 2026-12-01 on chapter backdrops and Kindle (`client/index.html` `BEUK:kindlebackdrop`): "Warn + show the
truth", then "note plus leave it out of the KDP file". In Kindle Previewer 4.0.5 (V, The House of Mirrors, KDP EPUB) the
painting behind a chapter's opening was gone and the words were fine. The KDP preset's file now leaves backdrops out;
the KDP eBook card's position line (kdp-e-87) says so as a note on a pass, and a file that still carries backdrops gets a
warning that states the evidence and never decides the verdict; a Kindle preview shows the chapter without the painting
and the note below. None of the words claims KDP ruled. The new keys are in `KINDLEBACKDROP_STRINGS` (English and the 12
packs beside it, after the title flag's block), and for Hindi and Marathi in the `BEUK:ui-hi-mr` block after
`store.ebk.n.title`. **English is Claude's, for V to confirm in the PR (`preview.backdropKindle` is V's own wording). All
14 other languages below are UNSIGNED drafts written by Claude by hand: not approved, not read by a native speaker.** No
translation service or API was called. "Backdrop" follows each language's existing `store.ebk.note.position` draft (for
example *imagen de fondo*, *image de fond*, *Hintergrundbild*). The section number may change when another branch's
section merges first. It is not covered by V's sign-off of sections 14 to 24.

- `store.ebk.note.position` (CHANGED; it was section 23's, signed off as "Beuk isn't sure KDP's rule covers this use and
  is confirming it"): now the note on the warning a file that still carries backdrops gets. All 15 languages are new drafts.
- `store.ebk.f.backdrops` (new): that warning's finding. `{list}` is the chapter files that carry a backdrop.
- `store.ebk.note.backdropsOut` (new): the note on the position line when the KDP file leaves the book's backdrops out.
- `preview.backdropKindle` (new): the line under a Kindle preview (Paperwhite, Oasis, Kindle, Colorsoft) when the chapter
  on screen has a backdrop.
- English-only, no key: the export pane's check list said the stylesheet gives "float + initial-letter drop caps". The
  drop cap fix of this branch takes the initial-letter rule out, so the line now says "float drop caps". It was English-only
  before (no translation in any language) and stays English-only.

### `store.ebk.note.position`

- **en** (source, Claude's): Seen in Kindle Previewer 4.0.5; it is not a ruling from KDP. The file Beuk builds for KDP leaves backdrops out, and this file still has them. It's a warning and doesn't decide whether the book is ready.
- **es** Español: `Visto en Kindle Previewer 4.0.5; no es una decisión de KDP. El archivo que Beuk crea para KDP deja fuera las imágenes de fondo, y este archivo todavía las tiene. Es un aviso y no decide si el libro está listo.`
- **fr** Français: `Constaté dans Kindle Previewer 4.0.5 ; ce n’est pas une décision de KDP. Le fichier que Beuk crée pour KDP laisse de côté les images de fond, et ce fichier les contient encore. C’est un avertissement qui ne décide pas si le livre est prêt.`
- **de** Deutsch: `Beobachtet im Kindle Previewer 4.0.5; das ist keine Entscheidung von KDP. Die Datei, die Beuk für KDP erstellt, lässt Hintergrundbilder weg, und diese Datei enthält sie noch. Es ist eine Warnung und entscheidet nicht, ob das Buch bereit ist.`
- **it** Italiano: `Osservato in Kindle Previewer 4.0.5; non è una decisione di KDP. Il file che Beuk prepara per KDP lascia fuori le immagini di sfondo, e questo file le contiene ancora. È un avviso e non decide se il libro è pronto.`
- **pt** Português: `Observado no Kindle Previewer 4.0.5; não é uma decisão da KDP. O ficheiro que o Beuk cria para a KDP deixa de fora as imagens de fundo, e este ficheiro ainda as tem. É um aviso e não decide se o livro está pronto.`
- **nl** Nederlands: `Gezien in Kindle Previewer 4.0.5; het is geen uitspraak van KDP. Het bestand dat Beuk voor KDP maakt, laat achtergrondafbeeldingen weg, en dit bestand heeft ze nog. Het is een waarschuwing en beslist niet of het boek klaar is.`
- **pl** Polski: `Zaobserwowano w Kindle Previewer 4.0.5; to nie jest decyzja KDP. Plik, który Beuk tworzy dla KDP, pomija obrazy tła, a ten plik nadal je zawiera. To ostrzeżenie, które nie rozstrzyga, czy książka jest gotowa.`
- **ru** Русский: `Замечено в Kindle Previewer 4.0.5; это не решение KDP. Файл, который Beuk делает для KDP, не включает фоновые изображения, а в этом файле они ещё есть. Это предупреждение, и оно не решает, готова ли книга.`
- **tr** Türkçe: `Kindle Previewer 4.0.5'te görüldü; bu KDP'nin bir kararı değil. Beuk'un KDP için hazırladığı dosya arka plan resimlerini dışarıda bırakır, bu dosyada ise hâlâ var. Bu bir uyarıdır ve kitabın hazır olup olmadığına karar vermez.`
- **ar** العربية: `لوحظ ذلك في Kindle Previewer 4.0.5، وليس قرارًا من KDP. الملف الذي يبنيه Beuk لـ KDP يستبعد صور الخلفية، وهذا الملف ما زال يحتويها. هذا تحذير ولا يقرر ما إذا كان الكتاب جاهزًا.`
- **hi** हिन्दी: `यह Kindle Previewer 4.0.5 में देखा गया है, KDP का फ़ैसला नहीं। Beuk KDP के लिए जो फ़ाइल बनाता है उसमें पृष्ठभूमि वाली तस्वीरें नहीं होतीं, और इस फ़ाइल में वे अब भी हैं। यह एक चेतावनी है और यह तय नहीं करती कि किताब तैयार है या नहीं।`
- **mr** मराठी: `हे Kindle Previewer 4.0.5 मध्ये दिसले आहे, KDP चा निर्णय नाही. Beuk KDP साठी जी फाइल बनवते तिच्यात पार्श्वभूमी चित्रे नसतात, आणि या फाइलमध्ये ती अजून आहेत. ही एक सूचना आहे आणि पुस्तक तयार आहे की नाही हे ती ठरवत नाही.`
- **ja** 日本語: `Kindle Previewer 4.0.5 で確認したことで、KDP の判断ではありません。Beuk が KDP 向けに作るファイルには背景画像を含めませんが、このファイルにはまだ含まれています。これは警告で、本の準備ができているかの判定には使いません。`
- **zh-Hans** 简体中文: `这是在 Kindle Previewer 4.0.5 中观察到的，并非 KDP 的裁定。Beuk 为 KDP 生成的文件不含背景图片，而这个文件仍然包含。这只是警告，不决定书是否已准备好。`

### `store.ebk.f.backdrops`

- **en** (source, Claude's): Chapter backdrops don't show on Kindle. In Kindle Previewer 4.0.5 the painting behind a chapter's opening was gone and its words were fine, so Kindle readers see these chapters without their painting: {list}.
- **es** Español: `Las imágenes de fondo de los capítulos no se ven en Kindle. En Kindle Previewer 4.0.5 la pintura detrás de la apertura de un capítulo había desaparecido y el texto estaba bien, así que los lectores de Kindle ven estos capítulos sin su pintura: {list}.`
- **fr** Français: `Les images de fond des chapitres ne s’affichent pas sur Kindle. Dans Kindle Previewer 4.0.5, la peinture derrière l’ouverture d’un chapitre avait disparu et le texte était intact. Les lecteurs Kindle voient donc ces chapitres sans leur peinture : {list}.`
- **de** Deutsch: `Kapitel-Hintergrundbilder werden auf Kindle nicht angezeigt. Im Kindle Previewer 4.0.5 fehlte das Bild hinter dem Anfang eines Kapitels, und der Text war in Ordnung. Kindle-Leser sehen diese Kapitel also ohne ihr Bild: {list}.`
- **it** Italiano: `Le immagini di sfondo dei capitoli non si vedono su Kindle. In Kindle Previewer 4.0.5 il dipinto dietro l'apertura di un capitolo era sparito e il testo era a posto, quindi chi legge su Kindle vede questi capitoli senza il loro dipinto: {list}.`
- **pt** Português: `As imagens de fundo dos capítulos não aparecem no Kindle. No Kindle Previewer 4.0.5 a pintura atrás da abertura de um capítulo tinha desaparecido e o texto estava bem, por isso os leitores do Kindle veem estes capítulos sem a sua pintura: {list}.`
- **nl** Nederlands: `Achtergrondafbeeldingen van hoofdstukken worden op Kindle niet getoond. In Kindle Previewer 4.0.5 was het schilderij achter het begin van een hoofdstuk verdwenen en was de tekst in orde, dus Kindle-lezers zien deze hoofdstukken zonder hun schilderij: {list}.`
- **pl** Polski: `Obrazy tła rozdziałów nie są widoczne na Kindle. W Kindle Previewer 4.0.5 obraz za początkiem rozdziału zniknął, a tekst był w porządku, więc czytelnicy na Kindle widzą te rozdziały bez ich obrazu: {list}.`
- **ru** Русский: `Фоновые изображения глав не показываются на Kindle. В Kindle Previewer 4.0.5 картина за началом главы пропала, а текст был в порядке, поэтому читатели Kindle видят эти главы без картины: {list}.`
- **tr** Türkçe: `Bölüm arka plan resimleri Kindle'da görünmez. Kindle Previewer 4.0.5'te bir bölümün açılışının arkasındaki resim kaybolmuştu ve metin sorunsuzdu; bu yüzden Kindle okurları bu bölümleri resimleri olmadan görür: {list}.`
- **ar** العربية: `لا تظهر صور خلفيات الفصول على Kindle. في Kindle Previewer 4.0.5 اختفت اللوحة التي خلف افتتاحية الفصل وبقي النص سليمًا، لذلك يرى قرّاء Kindle هذه الفصول من دون لوحتها: {list}.`
- **hi** हिन्दी: `अध्याय की पृष्ठभूमि वाली तस्वीरें Kindle पर नहीं दिखतीं। Kindle Previewer 4.0.5 में अध्याय की शुरुआत के पीछे की पेंटिंग गायब थी और शब्द ठीक थे, इसलिए Kindle के पाठक ये अध्याय बिना पेंटिंग के देखते हैं: {list}।`
- **mr** मराठी: `प्रकरणांची पार्श्वभूमी चित्रे Kindle वर दिसत नाहीत. Kindle Previewer 4.0.5 मध्ये प्रकरणाच्या सुरुवातीमागचे चित्र गायब होते आणि मजकूर ठीक होता, म्हणून Kindle वाचकांना ही प्रकरणे चित्राशिवाय दिसतात: {list}.`
- **ja** 日本語: `章の背景画像は Kindle では表示されません。Kindle Previewer 4.0.5 では、章の冒頭の後ろの絵が消え、本文は問題ありませんでした。そのため Kindle の読者には、次の章が絵なしで表示されます: {list}。`
- **zh-Hans** 简体中文: `章节背景图片在 Kindle 上不显示。在 Kindle Previewer 4.0.5 中，章节开头后面的画消失了，文字正常，因此 Kindle 读者看到的这些章节没有画：{list}。`

### `store.ebk.note.backdropsOut`

- **en** (source, Claude's): Kindle doesn't show chapter backdrops (seen in Kindle Previewer 4.0.5), so Beuk leaves them out of the file for KDP: Kindle readers see those chapters without the painting. Your backdrops stay in the book and in the files for other stores.
- **es** Español: `Kindle no muestra las imágenes de fondo de los capítulos (visto en Kindle Previewer 4.0.5), así que Beuk las deja fuera del archivo para KDP: los lectores de Kindle ven esos capítulos sin la pintura. Tus imágenes de fondo siguen en el libro y en los archivos para otras tiendas.`
- **fr** Français: `Kindle n’affiche pas les images de fond des chapitres (constaté dans Kindle Previewer 4.0.5), donc Beuk les laisse de côté dans le fichier pour KDP : les lecteurs Kindle voient ces chapitres sans la peinture. Vos images de fond restent dans le livre et dans les fichiers pour les autres boutiques.`
- **de** Deutsch: `Kindle zeigt Kapitel-Hintergrundbilder nicht an (beobachtet im Kindle Previewer 4.0.5), daher lässt Beuk sie in der Datei für KDP weg: Kindle-Leser sehen diese Kapitel ohne das Bild. Ihre Hintergrundbilder bleiben im Buch und in den Dateien für andere Shops.`
- **it** Italiano: `Kindle non mostra le immagini di sfondo dei capitoli (osservato in Kindle Previewer 4.0.5), quindi Beuk le lascia fuori dal file per KDP: chi legge su Kindle vede quei capitoli senza il dipinto. Le tue immagini di sfondo restano nel libro e nei file per gli altri store.`
- **pt** Português: `O Kindle não mostra as imagens de fundo dos capítulos (observado no Kindle Previewer 4.0.5), por isso o Beuk deixa-as de fora do ficheiro para a KDP: os leitores do Kindle veem esses capítulos sem a pintura. As suas imagens de fundo ficam no livro e nos ficheiros para as outras lojas.`
- **nl** Nederlands: `Kindle toont geen achtergrondafbeeldingen van hoofdstukken (gezien in Kindle Previewer 4.0.5), dus laat Beuk ze weg uit het bestand voor KDP: Kindle-lezers zien die hoofdstukken zonder het schilderij. Uw achtergrondafbeeldingen blijven in het boek en in de bestanden voor andere winkels.`
- **pl** Polski: `Kindle nie pokazuje obrazów tła rozdziałów (zaobserwowano w Kindle Previewer 4.0.5), więc Beuk pomija je w pliku dla KDP: czytelnicy na Kindle widzą te rozdziały bez obrazu. Twoje obrazy tła zostają w książce i w plikach dla innych sklepów.`
- **ru** Русский: `Kindle не показывает фоновые изображения глав (замечено в Kindle Previewer 4.0.5), поэтому Beuk не включает их в файл для KDP: читатели Kindle видят эти главы без картины. Ваши фоновые изображения остаются в книге и в файлах для других магазинов.`
- **tr** Türkçe: `Kindle bölüm arka plan resimlerini göstermez (Kindle Previewer 4.0.5'te görüldü), bu yüzden Beuk onları KDP dosyasının dışında bırakır: Kindle okurları bu bölümleri resim olmadan görür. Arka plan resimleriniz kitapta ve diğer mağazaların dosyalarında kalır.`
- **ar** العربية: `لا يعرض Kindle صور خلفيات الفصول (لوحظ ذلك في Kindle Previewer 4.0.5)، لذا يستبعدها Beuk من ملف KDP: يرى قرّاء Kindle تلك الفصول من دون اللوحة. تبقى صور الخلفية في كتابك وفي ملفات المتاجر الأخرى.`
- **hi** हिन्दी: `Kindle अध्याय की पृष्ठभूमि वाली तस्वीरें नहीं दिखाता (Kindle Previewer 4.0.5 में देखा गया), इसलिए Beuk उन्हें KDP वाली फ़ाइल से बाहर रखता है: Kindle के पाठक वे अध्याय बिना पेंटिंग के देखते हैं। आपकी पृष्ठभूमि वाली तस्वीरें किताब में और दूसरे स्टोर की फ़ाइलों में बनी रहती हैं।`
- **mr** मराठी: `Kindle प्रकरणांची पार्श्वभूमी चित्रे दाखवत नाही (Kindle Previewer 4.0.5 मध्ये दिसले), म्हणून Beuk ती KDP साठीच्या फाइलमधून वगळते: Kindle वाचकांना ती प्रकरणे चित्राशिवाय दिसतात. तुमची पार्श्वभूमी चित्रे पुस्तकात आणि इतर स्टोअरच्या फाइलींमध्ये तशीच राहतात.`
- **ja** 日本語: `Kindle は章の背景画像を表示しません（Kindle Previewer 4.0.5 で確認）。そのため Beuk は KDP 向けのファイルに背景画像を含めません。Kindle の読者には、それらの章が絵なしで表示されます。背景画像は本の中と、ほかのストア向けのファイルには残ります。`
- **zh-Hans** 简体中文: `Kindle 不显示章节背景图片（在 Kindle Previewer 4.0.5 中观察到），因此 Beuk 在给 KDP 的文件中不放入它们：Kindle 读者看到的这些章节没有画。你的背景图片仍保留在书中，以及给其他书店的文件中。`

### `preview.backdropKindle`

- **en** (source, V's wording): Backdrop not shown on Kindle
- **es** Español: `Imagen de fondo no mostrada en Kindle`
- **fr** Français: `Image de fond non affichée sur Kindle`
- **de** Deutsch: `Hintergrundbild auf Kindle nicht angezeigt`
- **it** Italiano: `Immagine di sfondo non mostrata su Kindle`
- **pt** Português: `Imagem de fundo não mostrada no Kindle`
- **nl** Nederlands: `Achtergrondafbeelding niet getoond op Kindle`
- **pl** Polski: `Obraz tła niewidoczny na Kindle`
- **ru** Русский: `Фон не показывается на Kindle`
- **tr** Türkçe: `Arka plan resmi Kindle'da gösterilmez`
- **ar** العربية: `الخلفية لا تظهر على Kindle`
- **hi** हिन्दी: `पृष्ठभूमि Kindle पर नहीं दिखती`
- **mr** मराठी: `पार्श्वभूमी Kindle वर दिसत नाही`
- **ja** 日本語: `背景画像は Kindle では表示されません`
- **zh-Hans** 简体中文: `Kindle 上不显示背景图片`

## 29. Every heavy task on the boat: its heading, its stages, its Cancel (29 keys, 2026-12-01)

The overlay that greys the page while a heavy task runs (V, 2026-12-01: "yes, put them all on the boat"): the
exports, a box set's Add a Book, and the jobs on Beuk's server (`studio/src/book/deskJob.ts` taskBusySeam,
`DeskBusy.tsx`). Its 29 keys sit in `client/index.html` `UI_STRINGS`: the `BEUK:taskbusy strings` block
(`TASKBUSY_STRINGS`, English and the 12 packs beside it, right after the `BEUK:deskbusy strings` block) and, for Hindi
and Marathi, the `BEUK:ui-hi-mr` block, after `deskbusy.draw`. **UNSIGNED. English is Claude's, for V to confirm in the
PR. All 14 other languages below are drafts written by Claude by hand: not approved, not read by a native speaker.** No
translation service or API was called. Numbered 29: sections 1 to 28 are taken.

- `taskbusy.stage.read` carries `{done}` and `{total}` (books read of the whole), not `{n}`: 1.0's rule picks a `Plural`
  twin for an `{n}` call. Hindi and Marathi put the total first, as `deskbusy.chapters` does.
- `taskbusy.background` is the button a server job's wait offers in place of Cancel ("Keep working"): the job goes on,
  and `taskbusy.waitNote` says so.

### `taskbusy.title.epub`

- **en** (source, Claude's): Building your store-ready EPUB
- **es** Español: `Creando tu EPUB listo para tiendas`
- **fr** Français: `Création de votre EPUB prêt pour les librairies`
- **de** Deutsch: `Ihr shopfertiges EPUB wird erstellt`
- **it** Italiano: `Creazione del tuo EPUB pronto per i negozi`
- **pt** Português: `A criar o seu EPUB pronto para as lojas`
- **nl** Nederlands: `Uw winkelklare EPUB wordt gemaakt`
- **pl** Polski: `Tworzenie EPUB-a gotowego dla księgarni`
- **ru** Русский: `Создаём EPUB, готовый для магазинов`
- **tr** Türkçe: `Mağazaya hazır EPUB'ınız oluşturuluyor`
- **ar** العربية: `جارٍ إنشاء ملف EPUB الجاهز للمتاجر`
- **hi** हिन्दी: `स्टोर के लिए तैयार आपकी EPUB बन रही है`
- **mr** मराठी: `स्टोरसाठी तयार तुमची EPUB तयार होत आहे`
- **ja** 日本語: `ストア向け EPUB を作成しています`
- **zh-Hans** 简体中文: `正在生成可上架的 EPUB`

### `taskbusy.title.docx`

- **en** (source, Claude's): Building your Word document
- **es** Español: `Creando tu documento de Word`
- **fr** Français: `Création de votre document Word`
- **de** Deutsch: `Ihr Word-Dokument wird erstellt`
- **it** Italiano: `Creazione del tuo documento Word`
- **pt** Português: `A criar o seu documento Word`
- **nl** Nederlands: `Uw Word-document wordt gemaakt`
- **pl** Polski: `Tworzenie dokumentu Word`
- **ru** Русский: `Создаём документ Word`
- **tr** Türkçe: `Word belgeniz oluşturuluyor`
- **ar** العربية: `جارٍ إنشاء مستند Word`
- **hi** हिन्दी: `आपका Word दस्तावेज़ बन रहा है`
- **mr** मराठी: `तुमचा Word दस्तऐवज तयार होत आहे`
- **ja** 日本語: `Word 文書を作成しています`
- **zh-Hans** 简体中文: `正在生成 Word 文档`

### `taskbusy.title.boxset`

- **en** (source, Claude's): Building your box set
- **es** Español: `Creando tu colección`
- **fr** Français: `Création de votre coffret`
- **de** Deutsch: `Ihre Sammelausgabe wird erstellt`
- **it** Italiano: `Creazione del tuo cofanetto`
- **pt** Português: `A criar a sua coletânea`
- **nl** Nederlands: `Uw verzamelbundel wordt gemaakt`
- **pl** Polski: `Tworzenie zestawu książek`
- **ru** Русский: `Создаём сборник`
- **tr** Türkçe: `Kutu setiniz oluşturuluyor`
- **ar** العربية: `جارٍ إنشاء مجموعتك`
- **hi** हिन्दी: `आपका बॉक्स सेट बन रहा है`
- **mr** मराठी: `तुमचा बॉक्स सेट तयार होत आहे`
- **ja** 日本語: `ボックスセットを作成しています`
- **zh-Hans** 简体中文: `正在生成套装书`

### `taskbusy.title.ms`

- **en** (source, Claude's): Building your submission manuscript
- **es** Español: `Creando tu manuscrito para envío`
- **fr** Français: `Création de votre manuscrit de soumission`
- **de** Deutsch: `Ihr Einsendemanuskript wird erstellt`
- **it** Italiano: `Creazione del tuo manoscritto per l’invio`
- **pt** Português: `A criar o seu manuscrito para submissão`
- **nl** Nederlands: `Uw inzendingsmanuscript wordt gemaakt`
- **pl** Polski: `Tworzenie maszynopisu do wysłania`
- **ru** Русский: `Создаём рукопись для отправки`
- **tr** Türkçe: `Gönderim taslağınız oluşturuluyor`
- **ar** العربية: `جارٍ إنشاء مخطوطة التقديم`
- **hi** हिन्दी: `भेजने के लिए आपकी पांडुलिपि बन रही है`
- **mr** मराठी: `पाठवण्यासाठी तुमचे हस्तलिखित तयार होत आहे`
- **ja** 日本語: `投稿用原稿を作成しています`
- **zh-Hans** 简体中文: `正在生成投稿稿件`

### `taskbusy.title.acx`

- **en** (source, Claude's): Building your audio script
- **es** Español: `Creando tu guion de audio`
- **fr** Français: `Création de votre script audio`
- **de** Deutsch: `Ihr Hörbuchskript wird erstellt`
- **it** Italiano: `Creazione del tuo copione audio`
- **pt** Português: `A criar o seu guião de áudio`
- **nl** Nederlands: `Uw audioscript wordt gemaakt`
- **pl** Polski: `Tworzenie scenariusza audio`
- **ru** Русский: `Создаём сценарий аудиокниги`
- **tr** Türkçe: `Sesli kitap metniniz oluşturuluyor`
- **ar** العربية: `جارٍ إنشاء النص الصوتي`
- **hi** हिन्दी: `आपकी ऑडियो स्क्रिप्ट बन रही है`
- **mr** मराठी: `तुमची ऑडिओ स्क्रिप्ट तयार होत आहे`
- **ja** 日本語: `オーディオ台本を作成しています`
- **zh-Hans** 简体中文: `正在生成有声书脚本`

### `taskbusy.title.wrap`

- **en** (source, Claude's): Making your cover wrap
- **es** Español: `Creando la cubierta completa`
- **fr** Français: `Création de votre couverture complète`
- **de** Deutsch: `Ihr Rundumumschlag wird erstellt`
- **it** Italiano: `Creazione della tua copertina completa`
- **pt** Português: `A criar a sua capa completa`
- **nl** Nederlands: `Uw complete omslag wordt gemaakt`
- **pl** Polski: `Tworzenie pełnej okładki`
- **ru** Русский: `Создаём развёрнутую обложку`
- **tr** Türkçe: `Kapak sargınız oluşturuluyor`
- **ar** العربية: `جارٍ إنشاء الغلاف الكامل`
- **hi** हिन्दी: `आपका पूरा कवर बन रहा है`
- **mr** मराठी: `तुमचे पूर्ण कव्हर तयार होत आहे`
- **ja** 日本語: `カバー全体を作成しています`
- **zh-Hans** 简体中文: `正在生成完整封面`

### `taskbusy.title.lockedPdf`

- **en** (source, Claude's): Locking your print-ready PDF
- **es** Español: `Bloqueando tu PDF listo para imprenta`
- **fr** Français: `Verrouillage de votre PDF prêt à imprimer`
- **de** Deutsch: `Ihr druckfertiges PDF wird verschlossen`
- **it** Italiano: `Blocco del tuo PDF pronto per la stampa`
- **pt** Português: `A bloquear o seu PDF pronto para impressão`
- **nl** Nederlands: `Uw drukklare pdf wordt vergrendeld`
- **pl** Polski: `Blokowanie PDF-u gotowego do druku`
- **ru** Русский: `Защищаем паролем PDF для печати`
- **tr** Türkçe: `Baskıya hazır PDF'iniz kilitleniyor`
- **ar** العربية: `جارٍ قفل ملف PDF الجاهز للطباعة`
- **hi** हिन्दी: `छपाई के लिए तैयार आपकी PDF लॉक हो रही है`
- **mr** मराठी: `छपाईसाठी तयार तुमची PDF लॉक होत आहे`
- **ja** 日本語: `印刷用 PDF をロックしています`
- **zh-Hans** 简体中文: `正在锁定可印刷的 PDF`

### `taskbusy.title.boxAdd`

- **en** (source, Claude's): Adding books to your box set
- **es** Español: `Añadiendo libros a tu colección`
- **fr** Français: `Ajout de livres à votre coffret`
- **de** Deutsch: `Bücher werden Ihrer Sammelausgabe hinzugefügt`
- **it** Italiano: `Aggiunta di libri al tuo cofanetto`
- **pt** Português: `A adicionar livros à sua coletânea`
- **nl** Nederlands: `Er worden boeken aan uw verzamelbundel toegevoegd`
- **pl** Polski: `Dodawanie książek do zestawu`
- **ru** Русский: `Добавляем книги в сборник`
- **tr** Türkçe: `Kutu setinize kitaplar ekleniyor`
- **ar** العربية: `جارٍ إضافة كتب إلى مجموعتك`
- **hi** हिन्दी: `आपके बॉक्स सेट में किताबें जोड़ी जा रही हैं`
- **mr** मराठी: `तुमच्या बॉक्स सेटमध्ये पुस्तके जोडली जात आहेत`
- **ja** 日本語: `ボックスセットに本を追加しています`
- **zh-Hans** 简体中文: `正在向套装书添加书`

### `taskbusy.title.pdfx`

- **en** (source, Claude's): Making your print-ready PDF
- **es** Español: `Creando tu PDF listo para imprenta`
- **fr** Français: `Création de votre PDF prêt à imprimer`
- **de** Deutsch: `Ihr druckfertiges PDF wird erstellt`
- **it** Italiano: `Creazione del tuo PDF pronto per la stampa`
- **pt** Português: `A criar o seu PDF pronto para impressão`
- **nl** Nederlands: `Uw drukklare pdf wordt gemaakt`
- **pl** Polski: `Tworzenie PDF-u gotowego do druku`
- **ru** Русский: `Создаём PDF для печати`
- **tr** Türkçe: `Baskıya hazır PDF'iniz oluşturuluyor`
- **ar** العربية: `جارٍ إنشاء ملف PDF الجاهز للطباعة`
- **hi** हिन्दी: `छपाई के लिए तैयार आपकी PDF बन रही है`
- **mr** मराठी: `छपाईसाठी तयार तुमची PDF तयार होत आहे`
- **ja** 日本語: `印刷用 PDF を作成しています`
- **zh-Hans** 简体中文: `正在生成可印刷的 PDF`

### `taskbusy.title.epubcheck`

- **en** (source, Claude's): Checking your EPUB with EPUBCheck
- **es** Español: `Comprobando tu EPUB con EPUBCheck`
- **fr** Français: `Vérification de votre EPUB avec EPUBCheck`
- **de** Deutsch: `Ihr EPUB wird mit EPUBCheck geprüft`
- **it** Italiano: `Controllo del tuo EPUB con EPUBCheck`
- **pt** Português: `A verificar o seu EPUB com o EPUBCheck`
- **nl** Nederlands: `Uw EPUB wordt gecontroleerd met EPUBCheck`
- **pl** Polski: `Sprawdzanie EPUB-a narzędziem EPUBCheck`
- **ru** Русский: `Проверяем EPUB с помощью EPUBCheck`
- **tr** Türkçe: `EPUB'ınız EPUBCheck ile denetleniyor`
- **ar** العربية: `جارٍ فحص ملف EPUB بأداة EPUBCheck`
- **hi** हिन्दी: `EPUBCheck से आपकी EPUB जाँची जा रही है`
- **mr** मराठी: `EPUBCheck ने तुमची EPUB तपासली जात आहे`
- **ja** 日本語: `EPUBCheck で EPUB を確認しています`
- **zh-Hans** 简体中文: `正在用 EPUBCheck 检查 EPUB`

### `taskbusy.title.storecheck`

- **en** (source, Claude's): Running the store check
- **es** Español: `Haciendo la comprobación de tiendas`
- **fr** Français: `Vérification pour les librairies en cours`
- **de** Deutsch: `Die Shop-Prüfung läuft`
- **it** Italiano: `Controllo per i negozi in corso`
- **pt** Português: `A fazer a verificação para as lojas`
- **nl** Nederlands: `De winkelcontrole loopt`
- **pl** Polski: `Trwa sprawdzanie dla księgarni`
- **ru** Русский: `Идёт проверка для магазинов`
- **tr** Türkçe: `Mağaza denetimi çalışıyor`
- **ar** العربية: `جارٍ فحص الجاهزية للمتاجر`
- **hi** हिन्दी: `स्टोर जाँच चल रही है`
- **mr** मराठी: `स्टोर तपासणी चालू आहे`
- **ja** 日本語: `ストア確認を実行しています`
- **zh-Hans** 简体中文: `正在进行上架检查`

### `taskbusy.title.archive`

- **en** (source, Claude's): Saving a copy to your archive
- **es** Español: `Guardando una copia en tu archivo`
- **fr** Français: `Enregistrement d’une copie dans votre archive`
- **de** Deutsch: `Eine Kopie wird in Ihrem Archiv gespeichert`
- **it** Italiano: `Salvataggio di una copia nel tuo archivio`
- **pt** Português: `A guardar uma cópia no seu arquivo`
- **nl** Nederlands: `Een kopie wordt in uw archief bewaard`
- **pl** Polski: `Zapisywanie kopii w Twoim archiwum`
- **ru** Русский: `Сохраняем копию в ваш архив`
- **tr** Türkçe: `Bir kopya arşivinize kaydediliyor`
- **ar** العربية: `جارٍ حفظ نسخة في أرشيفك`
- **hi** हिन्दी: `आपके संग्रह में एक प्रति सेव की जा रही है`
- **mr** मराठी: `तुमच्या संग्रहात एक प्रत सेव्ह केली जात आहे`
- **ja** 日本語: `保管庫にコピーを保存しています`
- **zh-Hans** 简体中文: `正在把副本保存到你的存档`

### `taskbusy.stage.server`

- **en** (source, Claude's): Beuk's server is making the file…
- **es** Español: `El servidor de Beuk está creando el archivo…`
- **fr** Français: `Le serveur de Beuk crée le fichier…`
- **de** Deutsch: `Der Beuk-Server erstellt die Datei…`
- **it** Italiano: `Il server di Beuk sta creando il file…`
- **pt** Português: `O servidor do Beuk está a criar o ficheiro…`
- **nl** Nederlands: `De server van Beuk maakt het bestand…`
- **pl** Polski: `Serwer Beuk tworzy plik…`
- **ru** Русский: `Сервер Beuk создаёт файл…`
- **tr** Türkçe: `Beuk sunucusu dosyayı oluşturuyor…`
- **ar** العربية: `خادم Beuk يُنشئ الملف…`
- **hi** हिन्दी: `Beuk का सर्वर फ़ाइल बना रहा है…`
- **mr** मराठी: `Beuk चा सर्व्हर फाइल तयार करत आहे…`
- **ja** 日本語: `Beuk のサーバーがファイルを作成しています…`
- **zh-Hans** 简体中文: `Beuk 的服务器正在生成文件…`

### `taskbusy.stage.build`

- **en** (source, Claude's): Putting the file together…
- **es** Español: `Montando el archivo…`
- **fr** Français: `Assemblage du fichier…`
- **de** Deutsch: `Die Datei wird zusammengestellt…`
- **it** Italiano: `Composizione del file…`
- **pt** Português: `A montar o ficheiro…`
- **nl** Nederlands: `Het bestand wordt samengesteld…`
- **pl** Polski: `Składanie pliku…`
- **ru** Русский: `Собираем файл…`
- **tr** Türkçe: `Dosya bir araya getiriliyor…`
- **ar** العربية: `جارٍ تجميع الملف…`
- **hi** हिन्दी: `फ़ाइल जोड़ी जा रही है…`
- **mr** मराठी: `फाइल जुळवली जात आहे…`
- **ja** 日本語: `ファイルを組み立てています…`
- **zh-Hans** 简体中文: `正在组装文件…`

### `taskbusy.stage.fonts`

- **en** (source, Claude's): Fetching the typefaces it needs…
- **es** Español: `Trayendo las tipografías que necesita…`
- **fr** Français: `Récupération des polices nécessaires…`
- **de** Deutsch: `Die nötigen Schriften werden geholt…`
- **it** Italiano: `Recupero dei caratteri necessari…`
- **pt** Português: `A buscar os tipos de letra de que precisa…`
- **nl** Nederlands: `De benodigde lettertypen worden opgehaald…`
- **pl** Polski: `Pobieranie potrzebnych krojów pisma…`
- **ru** Русский: `Загружаем нужные шрифты…`
- **tr** Türkçe: `Gereken yazı tipleri alınıyor…`
- **ar** العربية: `جارٍ جلب الخطوط التي يحتاجها…`
- **hi** हिन्दी: `ज़रूरी टाइपफ़ेस लाए जा रहे हैं…`
- **mr** मराठी: `आवश्यक टाइपफेस आणत आहे…`
- **ja** 日本語: `必要な書体を取得しています…`
- **zh-Hans** 简体中文: `正在获取所需的字体…`

### `taskbusy.stage.pack`

- **en** (source, Claude's): Packing the file…
- **es** Español: `Empaquetando el archivo…`
- **fr** Français: `Compression du fichier…`
- **de** Deutsch: `Die Datei wird gepackt…`
- **it** Italiano: `Compressione del file…`
- **pt** Português: `A comprimir o ficheiro…`
- **nl** Nederlands: `Het bestand wordt ingepakt…`
- **pl** Polski: `Pakowanie pliku…`
- **ru** Русский: `Упаковываем файл…`
- **tr** Türkçe: `Dosya paketleniyor…`
- **ar** العربية: `جارٍ حزم الملف…`
- **hi** हिन्दी: `फ़ाइल पैक हो रही है…`
- **mr** मराठी: `फाइल पॅक होत आहे…`
- **ja** 日本語: `ファイルをまとめています…`
- **zh-Hans** 简体中文: `正在打包文件…`

### `taskbusy.stage.lock`

- **en** (source, Claude's): Locking it with your password…
- **es** Español: `Bloqueándolo con tu contraseña…`
- **fr** Français: `Verrouillage avec votre mot de passe…`
- **de** Deutsch: `Sie wird mit Ihrem Passwort verschlossen…`
- **it** Italiano: `Blocco con la tua password…`
- **pt** Português: `A bloqueá-lo com a sua palavra-passe…`
- **nl** Nederlands: `Het wordt vergrendeld met uw wachtwoord…`
- **pl** Polski: `Blokowanie Twoim hasłem…`
- **ru** Русский: `Защищаем вашим паролем…`
- **tr** Türkçe: `Parolanızla kilitleniyor…`
- **ar** العربية: `جارٍ قفله بكلمة المرور…`
- **hi** हिन्दी: `आपके पासवर्ड से लॉक हो रही है…`
- **mr** मराठी: `तुमच्या पासवर्डने लॉक होत आहे…`
- **ja** 日本語: `パスワードでロックしています…`
- **zh-Hans** 简体中文: `正在用你的密码锁定…`

### `taskbusy.stage.read`

- **en** (source, Claude's): Reading the books: {done} of {total}…
- **es** Español: `Leyendo los libros: {done} de {total}…`
- **fr** Français: `Lecture des livres : {done} sur {total}…`
- **de** Deutsch: `Die Bücher werden gelesen: {done} von {total}…`
- **it** Italiano: `Lettura dei libri: {done} di {total}…`
- **pt** Português: `A ler os livros: {done} de {total}…`
- **nl** Nederlands: `De boeken worden gelezen: {done} van {total}…`
- **pl** Polski: `Czytanie książek: {done} z {total}…`
- **ru** Русский: `Читаем книги: {done} из {total}…`
- **tr** Türkçe: `Kitaplar okunuyor: {done} / {total}…`
- **ar** العربية: `جارٍ قراءة الكتب: {done} من {total}…`
- **hi** हिन्दी: `किताबें पढ़ी जा रही हैं: {total} में से {done}…`
- **mr** मराठी: `पुस्तके वाचत आहे: {total} पैकी {done}…`
- **ja** 日本語: `本を読み込んでいます：{done} / {total}…`
- **zh-Hans** 简体中文: `正在读取书：{done} / {total}…`

### `taskbusy.stage.readAll`

- **en** (source, Claude's): Reading the books…
- **es** Español: `Leyendo los libros…`
- **fr** Français: `Lecture des livres…`
- **de** Deutsch: `Die Bücher werden gelesen…`
- **it** Italiano: `Lettura dei libri…`
- **pt** Português: `A ler os livros…`
- **nl** Nederlands: `De boeken worden gelezen…`
- **pl** Polski: `Czytanie książek…`
- **ru** Русский: `Читаем книги…`
- **tr** Türkçe: `Kitaplar okunuyor…`
- **ar** العربية: `جارٍ قراءة الكتب…`
- **hi** हिन्दी: `किताबें पढ़ी जा रही हैं…`
- **mr** मराठी: `पुस्तके वाचत आहे…`
- **ja** 日本語: `本を読み込んでいます…`
- **zh-Hans** 简体中文: `正在读取书…`

### `taskbusy.stage.fetchFile`

- **en** (source, Claude's): Fetching the file from your exports…
- **es** Español: `Trayendo el archivo de tus exportaciones…`
- **fr** Français: `Récupération du fichier dans vos exports…`
- **de** Deutsch: `Die Datei wird aus Ihren Exporten geholt…`
- **it** Italiano: `Recupero del file dalle tue esportazioni…`
- **pt** Português: `A buscar o ficheiro às suas exportações…`
- **nl** Nederlands: `Het bestand wordt uit uw exports gehaald…`
- **pl** Polski: `Pobieranie pliku z Twoich eksportów…`
- **ru** Русский: `Загружаем файл из ваших экспортов…`
- **tr** Türkçe: `Dosya dışa aktarımlarınızdan alınıyor…`
- **ar** العربية: `جارٍ جلب الملف من صادراتك…`
- **hi** हिन्दी: `आपके एक्सपोर्ट से फ़ाइल लाई जा रही है…`
- **mr** मराठी: `तुमच्या एक्सपोर्टमधून फाइल आणत आहे…`
- **ja** 日本語: `エクスポートからファイルを取得しています…`
- **zh-Hans** 简体中文: `正在从你的导出中获取文件…`

### `taskbusy.stage.upload`

- **en** (source, Claude's): Sending the book to Beuk's server…
- **es** Español: `Enviando el libro al servidor de Beuk…`
- **fr** Français: `Envoi du livre au serveur de Beuk…`
- **de** Deutsch: `Das Buch wird an den Beuk-Server gesendet…`
- **it** Italiano: `Invio del libro al server di Beuk…`
- **pt** Português: `A enviar o livro para o servidor do Beuk…`
- **nl** Nederlands: `Het boek wordt naar de server van Beuk gestuurd…`
- **pl** Polski: `Wysyłanie książki na serwer Beuk…`
- **ru** Русский: `Отправляем книгу на сервер Beuk…`
- **tr** Türkçe: `Kitap Beuk sunucusuna gönderiliyor…`
- **ar** العربية: `جارٍ إرسال الكتاب إلى خادم Beuk…`
- **hi** हिन्दी: `किताब Beuk के सर्वर पर भेजी जा रही है…`
- **mr** मराठी: `पुस्तक Beuk च्या सर्व्हरवर पाठवत आहे…`
- **ja** 日本語: `本を Beuk のサーバーへ送っています…`
- **zh-Hans** 简体中文: `正在把书发送到 Beuk 的服务器…`

### `taskbusy.stage.wait`

- **en** (source, Claude's): Beuk's server is working on it. A long book can take a few minutes…
- **es** Español: `El servidor de Beuk está trabajando en ello. Un libro largo puede tardar unos minutos…`
- **fr** Français: `Le serveur de Beuk y travaille. Un long livre peut prendre quelques minutes…`
- **de** Deutsch: `Der Beuk-Server arbeitet daran. Ein langes Buch kann einige Minuten dauern…`
- **it** Italiano: `Il server di Beuk ci sta lavorando. Un libro lungo può richiedere qualche minuto…`
- **pt** Português: `O servidor do Beuk está a tratar disso. Um livro longo pode demorar alguns minutos…`
- **nl** Nederlands: `De server van Beuk is ermee bezig. Een lang boek kan een paar minuten duren…`
- **pl** Polski: `Serwer Beuk nad tym pracuje. Długa książka może zająć kilka minut…`
- **ru** Русский: `Сервер Beuk работает над этим. Длинная книга может занять несколько минут…`
- **tr** Türkçe: `Beuk sunucusu üzerinde çalışıyor. Uzun bir kitap birkaç dakika sürebilir…`
- **ar** العربية: `خادم Beuk يعمل على ذلك. قد يستغرق كتاب طويل بضع دقائق…`
- **hi** हिन्दी: `Beuk का सर्वर इस पर काम कर रहा है। लंबी किताब में कुछ मिनट लग सकते हैं…`
- **mr** मराठी: `Beuk चा सर्व्हर यावर काम करत आहे. मोठ्या पुस्तकाला काही मिनिटे लागू शकतात…`
- **ja** 日本語: `Beuk のサーバーが作業中です。長い本は数分かかることがあります…`
- **zh-Hans** 简体中文: `Beuk 的服务器正在处理。长书可能需要几分钟…`

### `taskbusy.stage.save`

- **en** (source, Claude's): Saving the file…
- **es** Español: `Guardando el archivo…`
- **fr** Français: `Enregistrement du fichier…`
- **de** Deutsch: `Die Datei wird gespeichert…`
- **it** Italiano: `Salvataggio del file…`
- **pt** Português: `A guardar o ficheiro…`
- **nl** Nederlands: `Het bestand wordt opgeslagen…`
- **pl** Polski: `Zapisywanie pliku…`
- **ru** Русский: `Сохраняем файл…`
- **tr** Türkçe: `Dosya kaydediliyor…`
- **ar** العربية: `جارٍ حفظ الملف…`
- **hi** हिन्दी: `फ़ाइल सेव हो रही है…`
- **mr** मराठी: `फाइल सेव्ह होत आहे…`
- **ja** 日本語: `ファイルを保存しています…`
- **zh-Hans** 简体中文: `正在保存文件…`

### `taskbusy.bar`

- **en** (source, Claude's): Progress of this task
- **es** Español: `Progreso de esta tarea`
- **fr** Français: `Progression de cette tâche`
- **de** Deutsch: `Fortschritt dieser Aufgabe`
- **it** Italiano: `Avanzamento di questa attività`
- **pt** Português: `Progresso desta tarefa`
- **nl** Nederlands: `Voortgang van deze taak`
- **pl** Polski: `Postęp tego zadania`
- **ru** Русский: `Ход этой задачи`
- **tr** Türkçe: `Bu görevin ilerlemesi`
- **ar** العربية: `تقدّم هذه المهمة`
- **hi** हिन्दी: `इस काम की प्रगति`
- **mr** मराठी: `या कामाची प्रगती`
- **ja** 日本語: `この作業の進行状況`
- **zh-Hans** 简体中文: `这项任务的进度`

### `taskbusy.noCancel`

- **en** (source, Claude's): This step is saving, so it cannot be stopped part-way.
- **es** Español: `Este paso está guardando, así que no se puede detener a medias.`
- **fr** Français: `Cette étape enregistre : elle ne peut pas être interrompue en cours de route.`
- **de** Deutsch: `Dieser Schritt speichert und kann daher nicht mittendrin angehalten werden.`
- **it** Italiano: `Questo passaggio sta salvando, quindi non si può fermare a metà.`
- **pt** Português: `Este passo está a guardar, por isso não pode ser interrompido a meio.`
- **nl** Nederlands: `Deze stap slaat op en kan daarom niet halverwege worden gestopt.`
- **pl** Polski: `Ten krok zapisuje, więc nie można go przerwać w połowie.`
- **ru** Русский: `На этом шаге идёт сохранение, поэтому его нельзя прервать на полпути.`
- **tr** Türkçe: `Bu adım kaydediyor; bu yüzden yarıda durdurulamaz.`
- **ar** العربية: `هذه الخطوة تحفظ، لذا لا يمكن إيقافها في منتصفها.`
- **hi** हिन्दी: `यह चरण सेव कर रहा है, इसलिए इसे बीच में रोका नहीं जा सकता।`
- **mr** मराठी: `या टप्प्यात सेव्ह होत आहे, म्हणून तो मध्येच थांबवता येत नाही.`
- **ja** 日本語: `この手順では保存しているため、途中で止めることはできません。`
- **zh-Hans** 简体中文: `这一步正在保存，因此不能中途停止。`

### `taskbusy.waitNote`

- **en** (source, Claude's): The server is already working on this and it cannot be stopped from here. You can keep working: the answer will be in its panel when it is ready.
- **es** Español: `El servidor ya está trabajando en esto y no se puede detener desde aquí. Puedes seguir trabajando: la respuesta estará en su panel cuando esté lista.`
- **fr** Français: `Le serveur y travaille déjà et cela ne peut pas être arrêté d’ici. Vous pouvez continuer à travailler : la réponse sera dans son panneau quand elle sera prête.`
- **de** Deutsch: `Der Server arbeitet bereits daran, das lässt sich von hier aus nicht anhalten. Sie können weiterarbeiten: Die Antwort steht in seinem Bereich, sobald sie da ist.`
- **it** Italiano: `Il server ci sta già lavorando e non si può fermare da qui. Puoi continuare a lavorare: la risposta sarà nel suo pannello quando è pronta.`
- **pt** Português: `O servidor já está a tratar disto e não pode ser interrompido daqui. Pode continuar a trabalhar: a resposta estará no painel quando estiver pronta.`
- **nl** Nederlands: `De server is hier al mee bezig en dat kan hiervandaan niet worden gestopt. U kunt verder werken: het antwoord staat in het paneel zodra het klaar is.`
- **pl** Polski: `Serwer już nad tym pracuje i nie da się tego zatrzymać stąd. Możesz pracować dalej: odpowiedź pojawi się w jego panelu, gdy będzie gotowa.`
- **ru** Русский: `Сервер уже работает над этим, и отсюда это не остановить. Можно продолжать работу: ответ появится в его панели, когда будет готов.`
- **tr** Türkçe: `Sunucu zaten bunun üzerinde çalışıyor ve buradan durdurulamaz. Çalışmaya devam edebilirsiniz: yanıt hazır olduğunda kendi panelinde olacak.`
- **ar** العربية: `الخادم يعمل على هذا بالفعل ولا يمكن إيقافه من هنا. يمكنك متابعة العمل: ستجد النتيجة في لوحتها عندما تجهز.`
- **hi** हिन्दी: `सर्वर पहले से इस पर काम कर रहा है और इसे यहाँ से रोका नहीं जा सकता। आप काम जारी रख सकते हैं: तैयार होने पर जवाब उसके पैनल में मिलेगा।`
- **mr** मराठी: `सर्व्हर आधीच यावर काम करत आहे आणि ते इथून थांबवता येत नाही. तुम्ही काम सुरू ठेवू शकता: तयार झाल्यावर उत्तर त्याच्या पॅनेलमध्ये मिळेल.`
- **ja** 日本語: `サーバーはすでにこの作業を進めており、ここからは止められません。作業を続けられます。準備ができたら結果はそのパネルに表示されます。`
- **zh-Hans** 简体中文: `服务器已经在处理，无法从这里停止。你可以继续工作：准备好后，结果会显示在它的面板里。`

### `taskbusy.background`

- **en** (source, Claude's): Keep working
- **es** Español: `Seguir trabajando`
- **fr** Français: `Continuer à travailler`
- **de** Deutsch: `Weiterarbeiten`
- **it** Italiano: `Continua a lavorare`
- **pt** Português: `Continuar a trabalhar`
- **nl** Nederlands: `Verder werken`
- **pl** Polski: `Pracuj dalej`
- **ru** Русский: `Продолжить работу`
- **tr** Türkçe: `Çalışmaya devam et`
- **ar** العربية: `متابعة العمل`
- **hi** हिन्दी: `काम जारी रखें`
- **mr** मराठी: `काम सुरू ठेवा`
- **ja** 日本語: `作業を続ける`
- **zh-Hans** 简体中文: `继续工作`

### `taskbusy.cancelled`

- **en** (source, Claude's): Stopped. Nothing was saved.
- **es** Español: `Detenido. No se ha guardado nada.`
- **fr** Français: `Arrêté. Rien n’a été enregistré.`
- **de** Deutsch: `Angehalten. Es wurde nichts gespeichert.`
- **it** Italiano: `Interrotto. Non è stato salvato nulla.`
- **pt** Português: `Parado. Nada foi guardado.`
- **nl** Nederlands: `Gestopt. Er is niets opgeslagen.`
- **pl** Polski: `Zatrzymano. Nic nie zostało zapisane.`
- **ru** Русский: `Остановлено. Ничего не сохранено.`
- **tr** Türkçe: `Durduruldu. Hiçbir şey kaydedilmedi.`
- **ar** العربية: `توقّف. لم يُحفظ شيء.`
- **hi** हिन्दी: `रोक दिया गया। कुछ भी सेव नहीं हुआ।`
- **mr** मराठी: `थांबवले. काहीही सेव्ह झाले नाही.`
- **ja** 日本語: `停止しました。何も保存されていません。`
- **zh-Hans** 简体中文: `已停止。没有保存任何内容。`

### `taskbusy.busy`

- **en** (source, Claude's): Something else is under way. Try again when it has finished.
- **es** Español: `Hay otra cosa en marcha. Vuelve a intentarlo cuando termine.`
- **fr** Français: `Une autre tâche est en cours. Réessayez quand elle sera terminée.`
- **de** Deutsch: `Gerade läuft schon etwas anderes. Versuchen Sie es noch einmal, wenn es fertig ist.`
- **it** Italiano: `C’è già qualcos’altro in corso. Riprova quando ha finito.`
- **pt** Português: `Já está outra coisa em curso. Tente de novo quando terminar.`
- **nl** Nederlands: `Er loopt al iets anders. Probeer het opnieuw als dat klaar is.`
- **pl** Polski: `Trwa już coś innego. Spróbuj ponownie, gdy się skończy.`
- **ru** Русский: `Уже выполняется другая задача. Попробуйте снова, когда она закончится.`
- **tr** Türkçe: `Şu anda başka bir iş sürüyor. Bittiğinde yeniden deneyin.`
- **ar** العربية: `هناك شيء آخر قيد التنفيذ. حاول مرة أخرى عندما ينتهي.`
- **hi** हिन्दी: `कुछ और चल रहा है। उसके पूरा होने पर फिर कोशिश करें।`
- **mr** मराठी: `दुसरे काहीतरी चालू आहे. ते पूर्ण झाल्यावर पुन्हा प्रयत्न करा.`
- **ja** 日本語: `別の作業が進行中です。終わってからもう一度お試しください。`
- **zh-Hans** 简体中文: `另一项任务正在进行。等它完成后再试一次。`

## 30. A frontispiece's type has a name (1 key, 2026-12-01)

V on prod (2026-12-01, build a30b4a7, "The House of Mirrors"): the Frontispiece's "Section type" box read
`import.type.frontispiece`. A section type's name is the key `import.type.<type>`; the Section type box, Add a page, the
outline's row names and the import report all ask for it, and a missing key is shown as the key itself. `UI_STRINGS` had
19 of them and none for the frontispiece, a type the import makes (Word, EPUB, PDF) and the book format lists
(`src/book/schema.ts` `KNOWN.sectionTypes`). Every other type in that list, and every type `client/index.html` names a
section by, already had its key in all 15 packs (checked by `studio/test/section-type-labels.test.ts`, which now guards
it). The new key is in `client/index.html` `UI_STRINGS`: the `BEUK:frontisname strings` block (`FRONTISNAME_STRINGS`,
English and the 12 packs beside it, after the `BEUK:kindlebackdrop strings` block) and, for Hindi and Marathi, the
`BEUK:ui-hi-mr` block, after `import.type.part`. **UNSIGNED. English is Claude's, for V to confirm in the PR. All 14 other
languages below are drafts written by Claude by hand: not approved, not read by a native speaker.** No translation
service or API was called. Each draft is the word the same pack already uses for the frontispiece in the image library's
"Remove a picture" dialog, where it names the place a picture is used (`imglib.role.frontispiece`, lower case there), with
a capital first letter as the pack's other type names have. Numbered 30: sections 1 to 29 are taken.

### `import.type.frontispiece`

- **en** (source, Claude's): Frontispiece
- **es** Español: `Frontispicio`
- **fr** Français: `Frontispice`
- **de** Deutsch: `Frontispiz`
- **it** Italiano: `Antiporta`
- **pt** Português: `Frontispício`
- **nl** Nederlands: `Frontispice`
- **pl** Polski: `Frontyspis`
- **ru** Русский: `Фронтиспис`
- **tr** Türkçe: `Ön resim`
- **ar** العربية: `صورة الواجهة`
- **hi** हिन्दी: `मुख-चित्र`
- **mr** मराठी: `मुखचित्र`
- **ja** 日本語: `口絵`
- **zh-Hans** 简体中文: `卷首插图`

## 31. "Remove from every chapter" (15 keys, 2026-12-01)

V, 2026-12-01: "We also need the option to remove from all chapters -> what we apply 'use on all chapters.'" Beside
"Use on every chapter…" at the end of a chapter's settings the studio now offers "Remove from every chapter…": the
backdrop, the drop cap or the small-caps lead-in taken off every chapter at once (`studio/src/chapters/everych.ts`
`removeFromEvery`, `EveryChapter.tsx`). Its 15 keys are in `client/index.html`, all `everych.rm*`: English and the
12 packs beside it in `EVERYCHAPTER_STRINGS` (`BEUK:everychapter`), Hindi and Marathi in the `BEUK:ui-hi-mr` block
after each pack's `everych.proseNone`. **English is Claude's, for V to confirm in the PR. All 14 other languages below
are UNSIGNED drafts written by Claude by hand: not approved, not read by a native speaker.** No translation service or API
was called. The section number may change when another branch's section merges first (take the next free number at
merge); it is not covered by any earlier sign-off.

How the drafts were made:

- Placeholders (`{n}`, `{total}`, `{setting}`, `{error}`) are kept byte for byte; `studio/test/every-chapter.test.tsx`
  checks it in every language with the 26 keys of section 5, and that no string has an exclamation mark.
- No plural forms, as section 5: every count stands after a colon ("Chapters with a backdrop now: {n} of {total}"). So the
  question is "Remove the backdrop from every chapter?" followed by the count, rather than "… from all {n} chapters?",
  which would need a plural form in Polish, Russian and Arabic.
- The verb follows each language's ordinary word for taking something off (es *quitar*, fr *retirer*, de *entfernen*,
  it *togliere*, pt *remover*, nl *verwijderen*, pl *usunąć*, ru *убрать*, tr *kaldırmak*, ar *إزالة*, ja 外す, zh 移除,
  hi हटाना, mr काढणे). The things removed are the chapter settings' own words for them (`editor.backdrop`,
  `editor.dropCap`, `editor.smallCaps` in each pack), and the scope sentence is section 5's `everych.scope` with
  "this chapter included" added (the remove reaches the open chapter too; the copy does not).
- `everych.rmDone` follows `everych.done`/`everych.doneItem`: **fr** keeps its space before the colon, **ja** and
  **zh-Hans** use the full-width colon. **ja** and **zh-Hans** put the total before the count, as section 5 does.
- `everych.rmFailed` follows each language's `everych.failed`.

Points worth a look:

- **tr** turns the questions into "… kaldırılsın mı?" (should it be removed?), the usual Turkish form for a confirm.
- **ar** uses the Arabic question mark (؟).
- **pt** (Portugal) uses *definição* (feminine), so the count reads "Capítulos que a têm agora".
- Under the backdrop row the question says the pictures stay in the book: removing a backdrop never deletes the picture
  from the book's library.

### `everych.rmOpen`

- **en** (source, Claude's): Remove from every chapter…
- **es** Español: `Quitar de todos los capítulos…`
- **fr** Français: `Retirer de tous les chapitres…`
- **de** Deutsch: `Aus allen Kapiteln entfernen…`
- **it** Italiano: `Togli da tutti i capitoli…`
- **pt** Português: `Remover de todos os capítulos…`
- **nl** Nederlands: `Uit elk hoofdstuk verwijderen…`
- **pl** Polski: `Usuń ze wszystkich rozdziałów…`
- **ru** Русский: `Убрать из всех глав…`
- **tr** Türkçe: `Tüm bölümlerden kaldır…`
- **ar** العربية: `إزالة من كل الفصول…`
- **hi** हिन्दी: `हर अध्याय से हटाएँ…`
- **mr** मराठी: `प्रत्येक प्रकरणातून काढा…`
- **ja** 日本語: `すべての章から外す…`
- **zh-Hans** 简体中文: `从所有章节移除…`

### `everych.rmApply`

- **en** (source, Claude's): Remove from every chapter
- **es** Español: `Quitar de todos los capítulos`
- **fr** Français: `Retirer de tous les chapitres`
- **de** Deutsch: `Aus allen Kapiteln entfernen`
- **it** Italiano: `Togli da tutti i capitoli`
- **pt** Português: `Remover de todos os capítulos`
- **nl** Nederlands: `Uit elk hoofdstuk verwijderen`
- **pl** Polski: `Usuń ze wszystkich rozdziałów`
- **ru** Русский: `Убрать из всех глав`
- **tr** Türkçe: `Tüm bölümlerden kaldır`
- **ar** العربية: `إزالة من كل الفصول`
- **hi** हिन्दी: `हर अध्याय से हटाएँ`
- **mr** मराठी: `प्रत्येक प्रकरणातून काढा`
- **ja** 日本語: `すべての章から外す`
- **zh-Hans** 简体中文: `从所有章节移除`

### `everych.rmScope`

- **en** (source, Claude's): Every chapter means every section in the body of the book except Part dividers, this chapter included. Chapters not included in the export are changed too. Front and back matter are not changed.
- **es** Español: `Todos los capítulos son todas las secciones del cuerpo del libro, salvo los separadores de parte, incluido este capítulo. Los capítulos no incluidos en la exportación también cambian. Las páginas iniciales y finales no cambian.`
- **fr** Français: `Tous les chapitres, c'est-à-dire toutes les sections du corps du livre, sauf les séparateurs de partie, ce chapitre compris. Les chapitres non inclus dans l'export sont modifiés eux aussi. Les pages liminaires et finales ne sont pas modifiées.`
- **de** Deutsch: `Alle Kapitel heißt: jeder Abschnitt im Hauptteil des Buchs außer den Teil-Trennern, dieses Kapitel eingeschlossen. Kapitel, die nicht in den Export aufgenommen sind, werden ebenfalls geändert. Frontmatter und Anhang werden nicht geändert.`
- **it** Italiano: `Tutti i capitoli significa tutte le sezioni del corpo del libro, tranne i divisori di parte, compreso questo capitolo. Cambiano anche i capitoli non inclusi nell'esportazione. Le pagine iniziali e finali non cambiano.`
- **pt** Português: `Todos os capítulos são todas as secções do corpo do livro, exceto os divisores de parte, incluindo este capítulo. Os capítulos não incluídos na exportação também são alterados. As páginas iniciais e finais não são alteradas.`
- **nl** Nederlands: `Elk hoofdstuk betekent: elke sectie in de hoofdtekst van het boek, behalve deelscheidingen, dit hoofdstuk inbegrepen. Hoofdstukken die niet in de export zijn opgenomen, worden ook gewijzigd. Het voormateriaal en de secties achterin worden niet gewijzigd.`
- **pl** Polski: `Wszystkie rozdziały to każda sekcja w treści głównej książki oprócz separatorów części, łącznie z tym rozdziałem. Rozdziały nieuwzględnione w eksporcie też się zmieniają. Materiały wstępne i końcowe się nie zmieniają.`
- **ru** Русский: `Все главы — это все разделы основного текста книги, кроме разделителей частей, включая эту главу. Главы, не включённые в экспорт, тоже изменяются. Начальные и заключительные страницы не изменяются.`
- **tr** Türkçe: `Tüm bölümler, kısım ayırıcıları dışında, bu bölüm de dahil olmak üzere kitabın gövdesindeki her bölümdür. Dışa aktarıma dahil edilmeyen bölümler de değişir. Ön ve arka sayfalar değişmez.`
- **ar** العربية: `كل الفصول تعني كل قسم في متن الكتاب ما عدا فواصل الأجزاء، ومنها هذا الفصل. الفصول غير المضمّنة في التصدير تتغيّر أيضًا. الصفحات الأولى والأخيرة لا تتغيّر.`
- **hi** हिन्दी: `हर अध्याय का मतलब है किताब के मुख्य हिस्से का हर सेक्शन, भाग-विभाजकों को छोड़कर, और यह अध्याय भी। जो अध्याय एक्सपोर्ट में शामिल नहीं हैं, वे भी बदलेंगे। शुरुआती पन्ने और आखिरी पन्ने नहीं बदलेंगे।`
- **mr** मराठी: `प्रत्येक प्रकरण म्हणजे पुस्तकाच्या मुख्य भागातील भाग-विभाजक सोडून प्रत्येक विभाग, हे प्रकरणही. एक्सपोर्टमध्ये समाविष्ट नसलेली प्रकरणेही बदलतात. सुरुवातीची पाने आणि शेवटची पाने बदलत नाहीत.`
- **ja** 日本語: `「すべての章」とは、本文にあるセクションのうち、部の区切りを除くすべてで、この章も含みます。書き出しに含めていない章も変更されます。前付けと後付けは変更されません。`
- **zh-Hans** 简体中文: `“所有章节”指正文中的每一节，部分隔页除外，也包括本章。未包含在导出中的章节也会更改。前置页和后置页不会更改。`

### `everych.rmPick`

- **en** (source, Claude's): Setting to remove from every chapter
- **es** Español: `Ajuste que se quita de todos los capítulos`
- **fr** Français: `Réglage à retirer de tous les chapitres`
- **de** Deutsch: `Einstellung, die aus allen Kapiteln entfernt wird`
- **it** Italiano: `Impostazione da togliere da tutti i capitoli`
- **pt** Português: `Definição a remover de todos os capítulos`
- **nl** Nederlands: `Instelling die uit elk hoofdstuk wordt verwijderd`
- **pl** Polski: `Ustawienie usuwane ze wszystkich rozdziałów`
- **ru** Русский: `Настройка, которая убирается из всех глав`
- **tr** Türkçe: `Tüm bölümlerden kaldırılacak ayar`
- **ar** العربية: `الإعداد الذي يُزال من كل الفصول`
- **hi** हिन्दी: `हर अध्याय से हटाने वाली सेटिंग`
- **mr** मराठी: `प्रत्येक प्रकरणातून काढायचे सेटिंग`
- **ja** 日本語: `すべての章から外す設定`
- **zh-Hans** 简体中文: `要从所有章节移除的设置`

### `everych.rmCount`

- **en** (source, Claude's): Chapters that have it now: {n} of {total}
- **es** Español: `Capítulos que lo tienen ahora: {n} de {total}`
- **fr** Français: `Chapitres qui l'ont maintenant : {n} sur {total}`
- **de** Deutsch: `Kapitel, die das jetzt haben: {n} von {total}`
- **it** Italiano: `Capitoli che ce l'hanno ora: {n} su {total}`
- **pt** Português: `Capítulos que a têm agora: {n} de {total}`
- **nl** Nederlands: `Hoofdstukken die het nu hebben: {n} van {total}`
- **pl** Polski: `Rozdziały, które to teraz mają: {n} z {total}`
- **ru** Русский: `Главы, где это есть сейчас: {n} из {total}`
- **tr** Türkçe: `Şu anda buna sahip bölümler: {n} / {total}`
- **ar** العربية: `الفصول التي فيها هذا الآن: {n} من {total}`
- **hi** हिन्दी: `अभी जिन अध्यायों में यह है: {total} में से {n}`
- **mr** मराठी: `सध्या हे असलेली प्रकरणे: {total} पैकी {n}`
- **ja** 日本語: `いまこの設定がある章：{total} 章中 {n} 章`
- **zh-Hans** 简体中文: `现在有此设置的章节：{total} 章中的 {n} 章`

### `everych.rmNone`

- **en** (source, Claude's): No chapter has it now.
- **es** Español: `Ningún capítulo lo tiene ahora.`
- **fr** Français: `Aucun chapitre ne l'a maintenant.`
- **de** Deutsch: `Kein Kapitel hat das jetzt.`
- **it** Italiano: `Nessun capitolo ce l'ha ora.`
- **pt** Português: `Nenhum capítulo a tem agora.`
- **nl** Nederlands: `Geen hoofdstuk heeft het nu.`
- **pl** Polski: `Żaden rozdział tego teraz nie ma.`
- **ru** Русский: `Сейчас этого нет ни в одной главе.`
- **tr** Türkçe: `Şu anda hiçbir bölümde yok.`
- **ar** العربية: `لا يوجد هذا في أي فصل الآن.`
- **hi** हिन्दी: `अभी किसी अध्याय में यह नहीं है।`
- **mr** मराठी: `सध्या कोणत्याही प्रकरणात हे नाही.`
- **ja** 日本語: `いまこの設定がある章はありません。`
- **zh-Hans** 简体中文: `现在没有章节有此设置。`

### `everych.rmNoneAll`

- **en** (source, Claude's): No chapter has a backdrop, a drop cap or a small-caps lead-in to remove.
- **es** Español: `Ningún capítulo tiene un fondo, una letra capital ni versalitas iniciales que quitar.`
- **fr** Français: `Aucun chapitre n'a d'arrière-plan, de lettrine ni de début en petites capitales à retirer.`
- **de** Deutsch: `Kein Kapitel hat einen Hintergrund, eine Initiale oder einen Kapitälchen-Anlauf, der sich entfernen ließe.`
- **it** Italiano: `Nessun capitolo ha uno sfondo, un capolettera o un inizio in maiuscoletto da togliere.`
- **pt** Português: `Nenhum capítulo tem fundo, capitular ou abertura em versaletes para remover.`
- **nl** Nederlands: `Geen hoofdstuk heeft een achtergrond, een initiaal of een aanhef in kleinkapitalen om te verwijderen.`
- **pl** Polski: `Żaden rozdział nie ma tła, inicjału ani początku kapitalikami do usunięcia.`
- **ru** Русский: `Ни в одной главе нет фона, буквицы или зачина капителью, которые можно убрать.`
- **tr** Türkçe: `Hiçbir bölümde kaldırılacak bir arka plan, büyük ilk harf ya da küçük büyük harfli giriş yok.`
- **ar** العربية: `لا يوجد في أي فصل خلفية أو حرف استهلالي كبير أو بداية بأحرف صغيرة كبيرة لإزالتها.`
- **hi** हिन्दी: `किसी भी अध्याय में हटाने के लिए पृष्ठभूमि, ड्रॉप कैप या स्मॉल-कैप्स शुरुआत नहीं है।`
- **mr** मराठी: `कोणत्याही प्रकरणात काढण्यासाठी पार्श्वभूमी, ड्रॉप कॅप किंवा स्मॉल-कॅप्स सुरुवात नाही.`
- **ja** 日本語: `外せる背景、ドロップキャップ、スモールキャップスの書き出しがある章はありません。`
- **zh-Hans** 简体中文: `没有章节有可移除的背景、首字放大或小型大写引子。`

### `everych.rmAskBackdrop`

- **en** (source, Claude's): Remove the backdrop from every chapter? Chapters with a backdrop now: {n} of {total}. Each loses its own backdrop, whatever picture it is; the pictures stay in the book.
- **es** Español: `¿Quitar el fondo de todos los capítulos? Capítulos con fondo ahora: {n} de {total}. Cada uno pierde su propio fondo, sea cual sea la imagen; las imágenes siguen en el libro.`
- **fr** Français: `Retirer l'arrière-plan de tous les chapitres ? Chapitres avec un arrière-plan maintenant : {n} sur {total}. Chacun perd son propre arrière-plan, quelle que soit l'image ; les images restent dans le livre.`
- **de** Deutsch: `Den Hintergrund aus allen Kapiteln entfernen? Kapitel mit Hintergrund jetzt: {n} von {total}. Jedes verliert seinen eigenen Hintergrund, welches Bild es auch ist; die Bilder bleiben im Buch.`
- **it** Italiano: `Togliere lo sfondo da tutti i capitoli? Capitoli con uno sfondo ora: {n} su {total}. Ognuno perde il proprio sfondo, qualunque sia l'immagine; le immagini restano nel libro.`
- **pt** Português: `Remover o fundo de todos os capítulos? Capítulos com fundo agora: {n} de {total}. Cada um perde o seu próprio fundo, seja qual for a imagem; as imagens ficam no livro.`
- **nl** Nederlands: `De achtergrond uit elk hoofdstuk verwijderen? Hoofdstukken met een achtergrond nu: {n} van {total}. Elk verliest zijn eigen achtergrond, welke afbeelding het ook is; de afbeeldingen blijven in het boek.`
- **pl** Polski: `Usunąć tło ze wszystkich rozdziałów? Rozdziały z tłem teraz: {n} z {total}. Każdy traci własne tło, niezależnie od obrazu; obrazy zostają w książce.`
- **ru** Русский: `Убрать фон из всех глав? Главы с фоном сейчас: {n} из {total}. Каждая теряет свой фон, какое бы это ни было изображение; изображения остаются в книге.`
- **tr** Türkçe: `Arka plan tüm bölümlerden kaldırılsın mı? Şu anda arka planı olan bölümler: {n} / {total}. Resim hangisi olursa olsun her biri kendi arka planını kaybeder; resimler kitapta kalır.`
- **ar** العربية: `إزالة الخلفية من كل الفصول؟ الفصول التي لها خلفية الآن: {n} من {total}. يفقد كل فصل خلفيته الخاصة أيًّا كانت الصورة؛ وتبقى الصور في الكتاب.`
- **hi** हिन्दी: `हर अध्याय से पृष्ठभूमि हटाएँ? अभी पृष्ठभूमि वाले अध्याय: {total} में से {n}। हर अध्याय की अपनी पृष्ठभूमि हटेगी, चाहे तस्वीर कोई भी हो; तस्वीरें किताब में बनी रहेंगी।`
- **mr** मराठी: `प्रत्येक प्रकरणातून पार्श्वभूमी काढायची? सध्या पार्श्वभूमी असलेली प्रकरणे: {total} पैकी {n}. चित्र कोणतेही असो, प्रत्येक प्रकरणाची स्वतःची पार्श्वभूमी जाईल; चित्रे पुस्तकात राहतील.`
- **ja** 日本語: `すべての章から背景を外しますか？いま背景がある章：{total} 章中 {n} 章。どの画像であっても、各章は自分の背景を失います。画像は本の中に残ります。`
- **zh-Hans** 简体中文: `从所有章节移除背景？现在有背景的章节：{total} 章中的 {n} 章。无论是哪张图片，每章都会失去自己的背景；图片仍保留在书中。`

### `everych.rmAskDropCap`

- **en** (source, Claude's): Remove the drop cap from every chapter? Chapters with a drop cap now: {n} of {total}. Each has its drop cap turned off.
- **es** Español: `¿Quitar la letra capital de todos los capítulos? Capítulos con letra capital ahora: {n} de {total}. En cada uno se desactiva la letra capital.`
- **fr** Français: `Retirer la lettrine de tous les chapitres ? Chapitres avec une lettrine maintenant : {n} sur {total}. La lettrine est désactivée dans chacun.`
- **de** Deutsch: `Die Initiale aus allen Kapiteln entfernen? Kapitel mit Initiale jetzt: {n} von {total}. In jedem wird die Initiale ausgeschaltet.`
- **it** Italiano: `Togliere il capolettera da tutti i capitoli? Capitoli con il capolettera ora: {n} su {total}. In ognuno il capolettera viene disattivato.`
- **pt** Português: `Remover a capitular de todos os capítulos? Capítulos com capitular agora: {n} de {total}. Em cada um, a capitular é desativada.`
- **nl** Nederlands: `De initiaal uit elk hoofdstuk verwijderen? Hoofdstukken met een initiaal nu: {n} van {total}. In elk ervan wordt de initiaal uitgezet.`
- **pl** Polski: `Usunąć inicjał ze wszystkich rozdziałów? Rozdziały z inicjałem teraz: {n} z {total}. W każdym inicjał zostaje wyłączony.`
- **ru** Русский: `Убрать буквицу из всех глав? Главы с буквицей сейчас: {n} из {total}. В каждой буквица выключается.`
- **tr** Türkçe: `Büyük ilk harf tüm bölümlerden kaldırılsın mı? Şu anda büyük ilk harfi olan bölümler: {n} / {total}. Her birinde büyük ilk harf kapatılır.`
- **ar** العربية: `إزالة الحرف الاستهلالي الكبير من كل الفصول؟ الفصول التي فيها حرف استهلالي كبير الآن: {n} من {total}. يُعطَّل الحرف الاستهلالي في كل منها.`
- **hi** हिन्दी: `हर अध्याय से ड्रॉप कैप हटाएँ? अभी ड्रॉप कैप वाले अध्याय: {total} में से {n}। हर अध्याय में ड्रॉप कैप बंद हो जाएगा।`
- **mr** मराठी: `प्रत्येक प्रकरणातून ड्रॉप कॅप काढायची? सध्या ड्रॉप कॅप असलेली प्रकरणे: {total} पैकी {n}. प्रत्येक प्रकरणात ड्रॉप कॅप बंद होईल.`
- **ja** 日本語: `すべての章からドロップキャップを外しますか？いまドロップキャップがある章：{total} 章中 {n} 章。各章でドロップキャップがオフになります。`
- **zh-Hans** 简体中文: `从所有章节移除首字放大？现在有首字放大的章节：{total} 章中的 {n} 章。每章的首字放大都会关闭。`

### `everych.rmAskSmallCaps`

- **en** (source, Claude's): Remove the small-caps lead-in from every chapter? Chapters with a small-caps lead-in now: {n} of {total}. Each has its lead-in turned off.
- **es** Español: `¿Quitar las versalitas iniciales de todos los capítulos? Capítulos con versalitas iniciales ahora: {n} de {total}. En cada uno se desactivan las versalitas iniciales.`
- **fr** Français: `Retirer le début en petites capitales de tous les chapitres ? Chapitres avec un début en petites capitales maintenant : {n} sur {total}. Il est désactivé dans chacun.`
- **de** Deutsch: `Den Kapitälchen-Anlauf aus allen Kapiteln entfernen? Kapitel mit Kapitälchen-Anlauf jetzt: {n} von {total}. In jedem wird er ausgeschaltet.`
- **it** Italiano: `Togliere l'inizio in maiuscoletto da tutti i capitoli? Capitoli con l'inizio in maiuscoletto ora: {n} su {total}. In ognuno viene disattivato.`
- **pt** Português: `Remover a abertura em versaletes de todos os capítulos? Capítulos com abertura em versaletes agora: {n} de {total}. Em cada um, é desativada.`
- **nl** Nederlands: `De aanhef in kleinkapitalen uit elk hoofdstuk verwijderen? Hoofdstukken met een aanhef in kleinkapitalen nu: {n} van {total}. In elk ervan wordt die uitgezet.`
- **pl** Polski: `Usunąć początek kapitalikami ze wszystkich rozdziałów? Rozdziały z początkiem kapitalikami teraz: {n} z {total}. W każdym zostaje on wyłączony.`
- **ru** Русский: `Убрать зачин капителью из всех глав? Главы с зачином капителью сейчас: {n} из {total}. В каждой он выключается.`
- **tr** Türkçe: `Küçük büyük harfli giriş tüm bölümlerden kaldırılsın mı? Şu anda küçük büyük harfli girişi olan bölümler: {n} / {total}. Her birinde kapatılır.`
- **ar** العربية: `إزالة البداية بأحرف صغيرة كبيرة من كل الفصول؟ الفصول التي فيها هذه البداية الآن: {n} من {total}. تُعطَّل في كل منها.`
- **hi** हिन्दी: `हर अध्याय से स्मॉल-कैप्स शुरुआत हटाएँ? अभी स्मॉल-कैप्स शुरुआत वाले अध्याय: {total} में से {n}। हर अध्याय में यह बंद हो जाएगी।`
- **mr** मराठी: `प्रत्येक प्रकरणातून स्मॉल-कॅप्स सुरुवात काढायची? सध्या स्मॉल-कॅप्स सुरुवात असलेली प्रकरणे: {total} पैकी {n}. प्रत्येक प्रकरणात ती बंद होईल.`
- **ja** 日本語: `すべての章からスモールキャップスの書き出しを外しますか？いまスモールキャップスの書き出しがある章：{total} 章中 {n} 章。各章でオフになります。`
- **zh-Hans** 简体中文: `从所有章节移除小型大写引子？现在有小型大写引子的章节：{total} 章中的 {n} 章。每章的小型大写引子都会关闭。`

### `everych.rmPoems`

- **en** (source, Claude's): Poems are left as they are.
- **es** Español: `Los poemas se dejan como están.`
- **fr** Français: `Les poèmes restent tels quels.`
- **de** Deutsch: `Gedichte bleiben, wie sie sind.`
- **it** Italiano: `Le poesie restano come sono.`
- **pt** Português: `Os poemas ficam como estão.`
- **nl** Nederlands: `Gedichten blijven zoals ze zijn.`
- **pl** Polski: `Wiersze zostają bez zmian.`
- **ru** Русский: `Стихотворения остаются как есть.`
- **tr** Türkçe: `Şiirler olduğu gibi kalır.`
- **ar** العربية: `القصائد تبقى كما هي.`
- **hi** हिन्दी: `कविताओं को जैसा है वैसा छोड़ा जाता है।`
- **mr** मराठी: `कविता आहेत तशाच ठेवल्या जातात.`
- **ja** 日本語: `詩はそのままです。`
- **zh-Hans** 简体中文: `诗歌保持不变。`

### `everych.rmWarn`

- **en** (source, Claude's): Only the chosen setting is removed; no text is changed.
- **es** Español: `Solo se quita el ajuste elegido; no se cambia ningún texto.`
- **fr** Français: `Seul le réglage choisi est retiré ; aucun texte n'est modifié.`
- **de** Deutsch: `Nur die gewählte Einstellung wird entfernt; kein Text wird geändert.`
- **it** Italiano: `Si toglie solo l'impostazione scelta; nessun testo viene modificato.`
- **pt** Português: `Só é removida a definição escolhida; nenhum texto é alterado.`
- **nl** Nederlands: `Alleen de gekozen instelling wordt verwijderd; er wordt geen tekst gewijzigd.`
- **pl** Polski: `Usuwane jest tylko wybrane ustawienie; żaden tekst się nie zmienia.`
- **ru** Русский: `Убирается только выбранная настройка; текст не изменяется.`
- **tr** Türkçe: `Yalnızca seçilen ayar kaldırılır; hiçbir metin değişmez.`
- **ar** العربية: `لا يُزال إلا الإعداد المختار؛ ولا يتغيّر أي نص.`
- **hi** हिन्दी: `सिर्फ़ चुनी गई सेटिंग हटेगी; कोई टेक्स्ट नहीं बदलेगा।`
- **mr** मराठी: `फक्त निवडलेले सेटिंग काढले जाते; कोणताही मजकूर बदलत नाही.`
- **ja** 日本語: `外すのは選んだ設定だけで、本文は変更されません。`
- **zh-Hans** 简体中文: `只移除所选的设置；不更改任何文字。`

### `everych.rmDone`

- **en** (source, Claude's): Removed from every chapter. {setting}: {n}
- **es** Español: `Quitado de todos los capítulos. {setting}: {n}`
- **fr** Français: `Retiré de tous les chapitres. {setting} : {n}`
- **de** Deutsch: `Aus allen Kapiteln entfernt. {setting}: {n}`
- **it** Italiano: `Tolto da tutti i capitoli. {setting}: {n}`
- **pt** Português: `Removido de todos os capítulos. {setting}: {n}`
- **nl** Nederlands: `Uit elk hoofdstuk verwijderd. {setting}: {n}`
- **pl** Polski: `Usunięto ze wszystkich rozdziałów. {setting}: {n}`
- **ru** Русский: `Убрано из всех глав. {setting}: {n}`
- **tr** Türkçe: `Tüm bölümlerden kaldırıldı. {setting}: {n}`
- **ar** العربية: `أُزيل من كل الفصول. {setting}: {n}`
- **hi** हिन्दी: `हर अध्याय से हटा दिया गया। {setting}: {n}`
- **mr** मराठी: `प्रत्येक प्रकरणातून काढले. {setting}: {n}`
- **ja** 日本語: `すべての章から外しました。{setting}：{n}`
- **zh-Hans** 简体中文: `已从所有章节移除。{setting}：{n}`

### `everych.rmNothing`

- **en** (source, Claude's): No chapter has it now. Nothing was changed.
- **es** Español: `Ningún capítulo lo tiene ahora. No se cambió nada.`
- **fr** Français: `Aucun chapitre ne l'a maintenant. Rien n'a été modifié.`
- **de** Deutsch: `Kein Kapitel hat das jetzt. Nichts wurde geändert.`
- **it** Italiano: `Nessun capitolo ce l'ha ora. Non è stato modificato nulla.`
- **pt** Português: `Nenhum capítulo a tem agora. Nada foi alterado.`
- **nl** Nederlands: `Geen hoofdstuk heeft het nu. Er is niets gewijzigd.`
- **pl** Polski: `Żaden rozdział tego teraz nie ma. Nic nie zostało zmienione.`
- **ru** Русский: `Сейчас этого нет ни в одной главе. Ничего не изменено.`
- **tr** Türkçe: `Şu anda hiçbir bölümde yok. Hiçbir şey değiştirilmedi.`
- **ar** العربية: `لا يوجد هذا في أي فصل الآن. لم يتغيّر شيء.`
- **hi** हिन्दी: `अभी किसी अध्याय में यह नहीं है। कुछ भी नहीं बदला गया।`
- **mr** मराठी: `सध्या कोणत्याही प्रकरणात हे नाही. काहीही बदलले नाही.`
- **ja** 日本語: `いまこの設定がある章はありません。何も変更していません。`
- **zh-Hans** 简体中文: `现在没有章节有此设置。没有任何更改。`

### `everych.rmFailed`

- **en** (source, Claude's): The setting could not be removed. Nothing was changed. The error was: {error}
- **es** Español: `No se pudo quitar el ajuste. No se cambió nada. El error fue: {error}`
- **fr** Français: `Le réglage n'a pas pu être retiré. Rien n'a été modifié. L'erreur était : {error}`
- **de** Deutsch: `Die Einstellung konnte nicht entfernt werden. Nichts wurde geändert. Der Fehler war: {error}`
- **it** Italiano: `Non è stato possibile togliere l'impostazione. Non è stato modificato nulla. L'errore era: {error}`
- **pt** Português: `Não foi possível remover a definição. Nada foi alterado. O erro foi: {error}`
- **nl** Nederlands: `De instelling kon niet worden verwijderd. Er is niets gewijzigd. De fout was: {error}`
- **pl** Polski: `Nie udało się usunąć ustawienia. Nic nie zostało zmienione. Błąd: {error}`
- **ru** Русский: `Не удалось убрать настройку. Ничего не изменено. Ошибка: {error}`
- **tr** Türkçe: `Ayar kaldırılamadı. Hiçbir şey değiştirilmedi. Hata şuydu: {error}`
- **ar** العربية: `تعذّرت إزالة الإعداد. لم يتغيّر شيء. الخطأ: {error}`
- **hi** हिन्दी: `सेटिंग हटाई नहीं जा सकी। कुछ भी नहीं बदला गया। गड़बड़ी यह थी: {error}`
- **mr** मराठी: `सेटिंग काढता आले नाही. काहीही बदलले नाही. त्रुटी अशी होती: {error}`
- **ja** 日本語: `設定を外せませんでした。何も変更していません。エラー：{error}`
- **zh-Hans** 简体中文: `无法移除该设置。没有任何更改。错误：{error}`
## 32. The Workshop (183 keys, 2026-12-01)

The Workshop, the studio's fourth centre tab (`studio/src/workshop/WorkshopPanel.tsx`, `RenameDialog.tsx`; offline
generator only, V's ruling of 2026-12-01). The keys are in `client/index.html`: `GENERATORS_STRINGS` (English and the 12
packs beside it, after the Kindle backdrop block), and for Hindi and Marathi at the end of their packs in `BEUK:ui-hi-mr`.
**Every translation below is an UNSIGNED draft: not approved, not read by a native speaker.** It is not covered by V's
sign-off of sections 14 to 24. The section number may change when another branch's section merges first.

- **107 keys came with Gemini's build** (`studio/src/workshop/strings.ts`, now deleted). Their English and all 14
  drafts are Gemini's (Google's model), moved here by a one-off script, unchanged, for the keys the 2.0 panel uses. Gemini
  also drafted Korean, Swedish and Bengali, which Beuk has no interface pack for; those were dropped, as were its keys for
  the Gemini provider, the key form, the 1.0 help drawer, name binding (ruling A) and the controls the panel does not
  have. Nobody at Beuk has read Gemini's drafts.
- **Portuguese: Gemini's 107 drafts are Brazilian Portuguese** (*Gênero*, *você*-forms and Brazilian spelling), and Beuk's
  Portuguese pack is European. Each of them is marked *(Brazilian: needs a European rewrite)* below. They are left as
  Gemini wrote them: no machine translation was run over them. Claude's 76 Portuguese drafts are European.
- **76 keys are Claude's**, English and all 14 drafts written by hand (no translation service or API was called), using
  Gemini's words for the fields they name (Genre, Era, Premise, Seed, Generate) and each language's own name for the
  Covenant and the Workshop: the panel's own words that Gemini's panel had in English only; the note and brief headings
  the Workshop writes into the Notebook or a chapter; Rename in the manuscript (`ws.rename.*`); what a refused write or
  a failed batch says (`ws.err.*`); History's labels for the snapshots before a rename and before a name is removed;
  the story presets (`ws.preset.*`) and the era names (`ws.eraName.*`). The presets and eras are shown in the
  interface language; when a field still holds one of them, the generator is given the English it was made for.

### `ws.accept`

- **en** (source, Gemini's): Accept
- **es** Español: `Aceptar`
- **fr** Français: `Accepter`
- **de** Deutsch: `Übernehmen`
- **it** Italiano: `Accetta`
- **pt** Português (Brazilian: needs a European rewrite): `Aceitar`
- **nl** Nederlands: `Accepteren`
- **pl** Polski: `Akceptuj`
- **ru** Русский: `Принять`
- **tr** Türkçe: `Kabul et`
- **ar** العربية: `قبول`
- **hi** हिन्दी: `स्वीकार करें`
- **mr** मराठी: `स्वीकारा`
- **ja** 日本語: `採用`
- **zh-Hans** 简体中文: `采纳`

### `ws.accepted`

- **en** (source, Gemini's): Accepted
- **es** Español: `Aceptado`
- **fr** Français: `Accepté`
- **de** Deutsch: `Übernommen`
- **it** Italiano: `Accettato`
- **pt** Português (Brazilian: needs a European rewrite): `Aceito`
- **nl** Nederlands: `Geaccepteerd`
- **pl** Polski: `Zaakceptowano`
- **ru** Русский: `Принято`
- **tr** Türkçe: `Kabul edildi`
- **ar** العربية: `مقبول`
- **hi** हिन्दी: `स्वीकृत`
- **mr** मराठी: `स्वीकारले`
- **ja** 日本語: `採用済み`
- **zh-Hans** 简体中文: `已采纳`

### `ws.altTextLabel`

- **en** (source, Gemini's): Alt text
- **es** Español: `Texto alternativo`
- **fr** Français: `Texte alternatif`
- **de** Deutsch: `Alt-Text`
- **it** Italiano: `Testo alt`
- **pt** Português (Brazilian: needs a European rewrite): `Texto alt`
- **nl** Nederlands: `Alt-tekst`
- **pl** Polski: `Tekst alt`
- **ru** Русский: `Альт-текст`
- **tr** Türkçe: `Alt metin`
- **ar** العربية: `النص البديل`
- **hi** हिन्दी: `वैकल्पिक पाठ`
- **mr** मराठी: `पर्यायी मजकूर`
- **ja** 日本語: `代替テキスト`
- **zh-Hans** 简体中文: `替代文本`

### `ws.appliedBookTitle`

- **en** (source, Gemini's): Book title updated
- **es** Español: `Título del libro actualizado`
- **fr** Français: `Titre du livre mis à jour`
- **de** Deutsch: `Buchtitel aktualisiert`
- **it** Italiano: `Titolo del libro aggiornato`
- **pt** Português (Brazilian: needs a European rewrite): `Título do livro atualizado`
- **nl** Nederlands: `Boektitel bijgewerkt`
- **pl** Polski: `Zaktualizowano tytuł książki`
- **ru** Русский: `Название книги обновлено`
- **tr** Türkçe: `Kitap adı güncellendi`
- **ar** العربية: `تم تحديث عنوان الكتاب`
- **hi** हिन्दी: `पुस्तक शीर्षक अपडेट हुआ`
- **mr** मराठी: `पुस्तकाचे शीर्षक अद्ययावत केले`
- **ja** 日本語: `本のタイトルを更新しました`
- **zh-Hans** 简体中文: `书名已更新`

### `ws.appliedChapterTitle`

- **en** (source, Gemini's): Applied to chapter
- **es** Español: `Aplicado al capítulo`
- **fr** Français: `Appliqué au chapitre`
- **de** Deutsch: `Auf Kapitel angewendet`
- **it** Italiano: `Applicato al capitolo`
- **pt** Português (Brazilian: needs a European rewrite): `Aplicado ao capítulo`
- **nl** Nederlands: `Toegepast op hoofdstuk`
- **pl** Polski: `Zastosowano w rozdziale`
- **ru** Русский: `Применено к главе`
- **tr** Türkçe: `Bölüme uygulandı`
- **ar** العربية: `تم التطبيق على الفصل`
- **hi** हिन्दी: `अध्याय पर लागू`
- **mr** मराठी: `प्रकरणाला लागू केले`
- **ja** 日本語: `章に適用済み`
- **zh-Hans** 简体中文: `已应用到章节`

### `ws.applyBookTitle`

- **en** (source, Gemini's): Apply as book title
- **es** Español: `Aplicar como título del libro`
- **fr** Français: `Appliquer comme titre du livre`
- **de** Deutsch: `Als Buchtitel übernehmen`
- **it** Italiano: `Applica come titolo del libro`
- **pt** Português (Brazilian: needs a European rewrite): `Aplicar como título do livro`
- **nl** Nederlands: `Instellen als boektitel`
- **pl** Polski: `Ustaw jako tytuł książki`
- **ru** Русский: `Сделать названием книги`
- **tr** Türkçe: `Kitap adı olarak uygula`
- **ar** العربية: `تعيين كعنوان للكتاب`
- **hi** हिन्दी: `पुस्तक शीर्षक के रूप में लागू करें`
- **mr** मराठी: `पुस्तकाचे शीर्षक म्हणून लागू करा`
- **ja** 日本語: `本のタイトルに設定`
- **zh-Hans** 简体中文: `设为本书标题`

### `ws.applyChapterTitle`

- **en** (source, Gemini's): Apply to current chapter
- **es** Español: `Aplicar al capítulo actual`
- **fr** Français: `Appliquer au chapitre actuel`
- **de** Deutsch: `Auf aktuelles Kapitel anwenden`
- **it** Italiano: `Applica al capitolo corrente`
- **pt** Português (Brazilian: needs a European rewrite): `Aplicar ao capítulo atual`
- **nl** Nederlands: `Toepassen op huidig hoofdstuk`
- **pl** Polski: `Zastosuj do bieżącego rozdziału`
- **ru** Русский: `Применить к текущей главе`
- **tr** Türkçe: `Geçerli bölüme uygula`
- **ar** العربية: `تطبيق على الفصل الحالي`
- **hi** हिन्दी: `वर्तमान अध्याय पर लागू करें`
- **mr** मराठी: `सध्याच्या प्रकरणाला लावा`
- **ja** 日本語: `現在の章に適用`
- **zh-Hans** 简体中文: `应用到当前章节`

### `ws.aspectLabel`

- **en** (source, Gemini's): Aspect
- **es** Español: `Proporción`
- **fr** Français: `Format`
- **de** Deutsch: `Format`
- **it** Italiano: `Proporzione`
- **pt** Português (Brazilian: needs a European rewrite): `Proporção`
- **nl** Nederlands: `Verhouding`
- **pl** Polski: `Proporcje`
- **ru** Русский: `Пропорция`
- **tr** Türkçe: `Oran`
- **ar** العربية: `النسبة`
- **hi** हिन्दी: `अनुपात`
- **mr** मराठी: `प्रमाण`
- **ja** 日本語: `比率`
- **zh-Hans** 简体中文: `比例`

### `ws.attachEpigraph`

- **en** (source, Gemini's): Attach to current chapter
- **es** Español: `Adjuntar al capítulo actual`
- **fr** Français: `Joindre au chapitre en cours`
- **de** Deutsch: `An aktuelles Kapitel anhängen`
- **it** Italiano: `Allega al capitolo corrente`
- **pt** Português (Brazilian: needs a European rewrite): `Anexar ao capítulo atual`
- **nl** Nederlands: `Aan huidig hoofdstuk koppelen`
- **pl** Polski: `Dołącz do bieżącego rozdziału`
- **ru** Русский: `Прикрепить к текущей главе`
- **tr** Türkçe: `Geçerli bölüme ekle`
- **ar** العربية: `إرفاق بالفصل الحالي`
- **hi** हिन्दी: `वर्तमान अध्याय में जोड़ें`
- **mr** मराठी: `सध्याच्या प्रकरणाला जोडा`
- **ja** 日本語: `現在の章に付ける`
- **zh-Hans** 简体中文: `附加到当前章节`

### `ws.candidates`

- **en** (source, Gemini's): Candidates
- **es** Español: `Propuestas`
- **fr** Français: `Propositions`
- **de** Deutsch: `Vorschläge`
- **it** Italiano: `Proposte`
- **pt** Português (Brazilian: needs a European rewrite): `Sugestões`
- **nl** Nederlands: `Voorstellen`
- **pl** Polski: `Propozycje`
- **ru** Русский: `Варианты`
- **tr** Türkçe: `Öneriler`
- **ar** العربية: `المقترحات`
- **hi** हिन्दी: `विकल्प`
- **mr** मराठी: `पर्याय`
- **ja** 日本語: `候補`
- **zh-Hans** 简体中文: `候选`

### `ws.candidatesEmpty`

- **en** (source, Gemini's): Press Generate to create a batch.
- **es** Español: `Pulsa Generar para crear un lote.`
- **fr** Français: `Appuyez sur Générer pour créer un lot.`
- **de** Deutsch: `Klicke auf Erzeugen für eine neue Auswahl.`
- **it** Italiano: `Premi Genera per creare un lotto.`
- **pt** Português (Brazilian: needs a European rewrite): `Clique em Gerar para criar um lote.`
- **nl** Nederlands: `Klik op Genereren om een reeks te maken.`
- **pl** Polski: `Naciśnij Generuj, aby utworzyć zestaw.`
- **ru** Русский: `Нажмите «Сгенерировать», чтобы создать подборку.`
- **tr** Türkçe: `Bir grup oluşturmak için Üret’e basın.`
- **ar** العربية: `اضغط «توليد» لإنشاء مجموعة.`
- **hi** हिन्दी: `सूची बनाने के लिए «बनाएँ» दबाएँ।`
- **mr** मराठी: `संच तयार करण्यासाठी «तयार करा» दाबा.`
- **ja** 日本語: `「生成」を押して候補を作成します。`
- **zh-Hans** 简体中文: `点击“生成”以创建一批候选。`

### `ws.chapterStyle`

- **en** (source, Gemini's): Title style
- **es** Español: `Estilo de título`
- **fr** Français: `Style de titre`
- **de** Deutsch: `Titelstil`
- **it** Italiano: `Stile del titolo`
- **pt** Português (Brazilian: needs a European rewrite): `Estilo do título`
- **nl** Nederlands: `Titelstijl`
- **pl** Polski: `Styl tytułu`
- **ru** Русский: `Стиль заголовка`
- **tr** Türkçe: `Başlık stili`
- **ar** العربية: `أسلوب العنوان`
- **hi** हिन्दी: `शीर्षक शैली`
- **mr** मराठी: `शीर्षक शैली`
- **ja** 日本語: `タイトルのスタイル`
- **zh-Hans** 简体中文: `标题风格`

### `ws.chapterStyle.action`

- **en** (source, Gemini's): Action
- **es** Español: `Acción`
- **fr** Français: `Action`
- **de** Deutsch: `Handlung`
- **it** Italiano: `Azione`
- **pt** Português (Brazilian: needs a European rewrite): `Ação`
- **nl** Nederlands: `Actie`
- **pl** Polski: `Dynamiczny`
- **ru** Русский: `Действие`
- **tr** Türkçe: `Eylem odaklı`
- **ar** العربية: `حركي`
- **hi** हिन्दी: `क्रिया-प्रधान`
- **mr** मराठी: `कृतीप्रधान`
- **ja** 日本語: `行動・動き`
- **zh-Hans** 简体中文: `动作型`

### `ws.chapterStyle.classic`

- **en** (source, Gemini's): Classic
- **es** Español: `Clásico`
- **fr** Français: `Classique`
- **de** Deutsch: `Klassisch`
- **it** Italiano: `Classico`
- **pt** Português (Brazilian: needs a European rewrite): `Clássico`
- **nl** Nederlands: `Klassiek`
- **pl** Polski: `Klasyczny`
- **ru** Русский: `Классический`
- **tr** Türkçe: `Klasik`
- **ar** العربية: `كلاسيكي`
- **hi** हिन्दी: `शास्त्रीय`
- **mr** मराठी: `अभिजात`
- **ja** 日本語: `古典風`
- **zh-Hans** 简体中文: `古典章回`

### `ws.chapterStyle.evocative`

- **en** (source, Gemini's): Evocative
- **es** Español: `Evocador`
- **fr** Français: `Évocateur`
- **de** Deutsch: `Atmosphärisch`
- **it** Italiano: `Evocativo`
- **pt** Português (Brazilian: needs a European rewrite): `Evocativo`
- **nl** Nederlands: `Sfeervol`
- **pl** Polski: `Nastrojowy`
- **ru** Русский: `Атмосферный`
- **tr** Türkçe: `Çağrışımlı`
- **ar** العربية: `إيحائي`
- **hi** हिन्दी: `भावपूर्ण`
- **mr** मराठी: `भावपूर्ण`
- **ja** 日本語: `叙情的`
- **zh-Hans** 简体中文: `意境型`

### `ws.chapterStyle.minimal`

- **en** (source, Gemini's): Minimal
- **es** Español: `Minimalista`
- **fr** Français: `Minimal`
- **de** Deutsch: `Minimalistisch`
- **it** Italiano: `Minimale`
- **pt** Português (Brazilian: needs a European rewrite): `Minimalista`
- **nl** Nederlands: `Minimalistisch`
- **pl** Polski: `Minimalistyczny`
- **ru** Русский: `Минимализм`
- **tr** Türkçe: `Minimal`
- **ar** العربية: `مقتضب`
- **hi** हिन्दी: `संक्षिप्त`
- **mr** मराठी: `अल्पाक्षरी`
- **ja** 日本語: `ミニマル`
- **zh-Hans** 简体中文: `极简型`

### `ws.chapterStyle.numbered`

- **en** (source, Gemini's): Numbered
- **es** Español: `Numerado`
- **fr** Français: `Numéroté`
- **de** Deutsch: `Nummeriert`
- **it** Italiano: `Numerato`
- **pt** Português (Brazilian: needs a European rewrite): `Numerado`
- **nl** Nederlands: `Genummerd`
- **pl** Polski: `Numerowany`
- **ru** Русский: `Нумерованный`
- **tr** Türkçe: `Numaralı`
- **ar** العربية: `مرقّم`
- **hi** हिन्दी: `क्रमांकित`
- **mr** मराठी: `क्रमांकित`
- **ja** 日本語: `番号付き`
- **zh-Hans** 简体中文: `编号型`

### `ws.chapterStyle.place`

- **en** (source, Gemini's): Place-led
- **es** Español: `De lugar`
- **fr** Français: `Par lieu`
- **de** Deutsch: `Ortsbezogen`
- **it** Italiano: `Basato sul luogo`
- **pt** Português (Brazilian: needs a European rewrite): `Por lugar`
- **nl** Nederlands: `Plaatsgericht`
- **pl** Polski: `Miejscowy`
- **ru** Русский: `По месту`
- **tr** Türkçe: `Mekân odaklı`
- **ar** العربية: `مكاني`
- **hi** हिन्दी: `स्थान-प्रधान`
- **mr** मराठी: `स्थानप्रधान`
- **ja** 日本語: `場所中心`
- **zh-Hans** 简体中文: `地点型`

### `ws.clearEpigraph`

- **en** (source, Gemini's): Remove chapter epigraph
- **es** Español: `Quitar epígrafe del capítulo`
- **fr** Français: `Retirer l’épigraphe du chapitre`
- **de** Deutsch: `Kapitelmotto entfernen`
- **it** Italiano: `Rimuovi epigrafe del capitolo`
- **pt** Português (Brazilian: needs a European rewrite): `Remover epígrafe do capítulo`
- **nl** Nederlands: `Hoofdstukmotto verwijderen`
- **pl** Polski: `Usuń motto rozdziału`
- **ru** Русский: `Удалить эпиграф главы`
- **tr** Türkçe: `Bölüm epigrafını kaldır`
- **ar** العربية: `إزالة استهلال الفصل`
- **hi** हिन्दी: `अध्याय पुरोवाक्य हटाएँ`
- **mr** मराठी: `प्रकरणाचे पुरोवाक्य काढा`
- **ja** 日本語: `章のエピグラフを外す`
- **zh-Hans** 简体中文: `移除章节题辞`

### `ws.copiedPrompt`

- **en** (source, Gemini's): Prompt copied
- **es** Español: `Descripción copiada`
- **fr** Français: `Prompt copié`
- **de** Deutsch: `Prompt kopiert`
- **it** Italiano: `Prompt copiato`
- **pt** Português (Brazilian: needs a European rewrite): `Prompt copiado`
- **nl** Nederlands: `Prompt gekopieerd`
- **pl** Polski: `Skopiowano prompt`
- **ru** Русский: `Промпт скопирован`
- **tr** Türkçe: `İstem kopyalandı`
- **ar** العربية: `تم نسخ الوصف`
- **hi** हिन्दी: `प्रॉम्प्ट कॉपी हुआ`
- **mr** मराठी: `प्रॉम्प्ट कॉपी झाला`
- **ja** 日本語: `コピーしました`
- **zh-Hans** 简体中文: `已复制提示词`

### `ws.copyPrompt`

- **en** (source, Gemini's): Copy prompt
- **es** Español: `Copiar descripción`
- **fr** Français: `Copier le prompt`
- **de** Deutsch: `Prompt kopieren`
- **it** Italiano: `Copia prompt`
- **pt** Português (Brazilian: needs a European rewrite): `Copiar prompt`
- **nl** Nederlands: `Prompt kopiëren`
- **pl** Polski: `Kopiuj prompt`
- **ru** Русский: `Копировать промпт`
- **tr** Türkçe: `İstemi kopyala`
- **ar** العربية: `نسخ الوصف`
- **hi** हिन्दी: `प्रॉम्प्ट कॉपी करें`
- **mr** मराठी: `प्रॉम्प्ट कॉपी करा`
- **ja** 日本語: `プロンプトをコピー`
- **zh-Hans** 简体中文: `复制提示词`

### `ws.craftHook`

- **en** (source, Gemini's): Craft note
- **es** Español: `Nota de oficio`
- **fr** Français: `Note de métier`
- **de** Deutsch: `Handwerkshinweis`
- **it** Italiano: `Nota di mestiere`
- **pt** Português (Brazilian: needs a European rewrite): `Nota de ofício`
- **nl** Nederlands: `Schrijftip`
- **pl** Polski: `Wskazówka warsztatowa`
- **ru** Русский: `Заметка автора`
- **tr** Türkçe: `Kurgu notu`
- **ar** العربية: `ملاحظة سردية`
- **hi** हिन्दी: `शिल्प संकेत`
- **mr** मराठी: `लेखन टीप`
- **ja** 日本語: `執筆メモ`
- **zh-Hans** 简体中文: `写作要点`

### `ws.currentEpigraph`

- **en** (source, Gemini's): Current chapter epigraph
- **es** Español: `Epígrafe del capítulo actual`
- **fr** Français: `Épigraphe du chapitre en cours`
- **de** Deutsch: `Aktuelles Kapitelmotto`
- **it** Italiano: `Epigrafe del capitolo corrente`
- **pt** Português (Brazilian: needs a European rewrite): `Epígrafe do capítulo atual`
- **nl** Nederlands: `Huidig hoofdstukmotto`
- **pl** Polski: `Motto bieżącego rozdziału`
- **ru** Русский: `Эпиграф текущей главы`
- **tr** Türkçe: `Geçerli bölüm epigrafı`
- **ar** العربية: `استهلال الفصل الحالي`
- **hi** हिन्दी: `वर्तमान अध्याय का पुरोवाक्य`
- **mr** मराठी: `सध्याच्या प्रकरणाचे पुरोवाक्य`
- **ja** 日本語: `現在の章のエピグラフ`
- **zh-Hans** 简体中文: `当前章节题辞`

### `ws.era`

- **en** (source, Gemini's): Era
- **es** Español: `Época`
- **fr** Français: `Époque`
- **de** Deutsch: `Epoche`
- **it** Italiano: `Epoca`
- **pt** Português (Brazilian: needs a European rewrite): `Época`
- **nl** Nederlands: `Tijdperk`
- **pl** Polski: `Epoka`
- **ru** Русский: `Эпоха`
- **tr** Türkçe: `Dönem`
- **ar** العربية: `الحقبة`
- **hi** हिन्दी: `काल`
- **mr** मराठी: `काळ`
- **ja** 日本語: `時代`
- **zh-Hans** 简体中文: `时代`

### `ws.eraPlaceholder`

- **en** (source, Gemini's): e.g. 1920s, Victorian, near future
- **es** Español: `p. ej. años 20, victoriana`
- **fr** Français: `ex. années 1920, victorienne`
- **de** Deutsch: `z. B. 1920er, viktorianisch`
- **it** Italiano: `es. anni ’20, vittoriana`
- **pt** Português (Brazilian: needs a European rewrite): `ex. anos 1920, vitoriana`
- **nl** Nederlands: `bijv. jaren 1920, victoriaans`
- **pl** Polski: `np. lata 20., epoka wiktoriańska`
- **ru** Русский: `напр. 1920-е, викторианская`
- **tr** Türkçe: `örn. 1920’ler, Viktorya dönemi`
- **ar** العربية: `مثلاً: العشرينيات، العصر الفيكتوري`
- **hi** हिन्दी: `जैसे 1920 का दशक, विक्टोरियाई`
- **mr** मराठी: `उदा. १९२० चे दशक, व्हिक्टोरियन`
- **ja** 日本語: `例：1920年代、ヴィクトリア朝`
- **zh-Hans** 简体中文: `例如：1920年代、维多利亚时期`

### `ws.frameKind`

- **en** (source, Gemini's): Document kind
- **es** Español: `Tipo de documento`
- **fr** Français: `Type de document`
- **de** Deutsch: `Dokumenttyp`
- **it** Italiano: `Tipo di documento`
- **pt** Português (Brazilian: needs a European rewrite): `Tipo de documento`
- **nl** Nederlands: `Documenttype`
- **pl** Polski: `Rodzaj dokumentu`
- **ru** Русский: `Вид документа`
- **tr** Türkçe: `Belge türü`
- **ar** العربية: `نوع الوثيقة`
- **hi** हिन्दी: `दस्तावेज़ प्रकार`
- **mr** मराठी: `दस्तऐवज प्रकार`
- **ja** 日本語: `文書の種類`
- **zh-Hans** 简体中文: `文书类型`

### `ws.frameKind.letterhead`

- **en** (source, Gemini's): Letterhead
- **es** Español: `Membrete`
- **fr** Français: `En-tête`
- **de** Deutsch: `Briefkopf`
- **it** Italiano: `Carta intestata`
- **pt** Português (Brazilian: needs a European rewrite): `Papel timbrado`
- **nl** Nederlands: `Briefhoofd`
- **pl** Polski: `Nagłówek listowy`
- **ru** Русский: `Бланк`
- **tr** Türkçe: `Antetli kâğıt`
- **ar** العربية: `ترويسة رسالة`
- **hi** हिन्दी: `लेटरहेड`
- **mr** मराठी: `लेटरहेड`
- **ja** 日本語: `便箋ヘッダー`
- **zh-Hans** 简体中文: `信笺抬头`

### `ws.frameKind.stamp`

- **en** (source, Gemini's): Stamp
- **es** Español: `Sello`
- **fr** Français: `Tampon`
- **de** Deutsch: `Stempel`
- **it** Italiano: `Timbro`
- **pt** Português (Brazilian: needs a European rewrite): `Carimbo`
- **nl** Nederlands: `Stempel`
- **pl** Polski: `Pieczęć`
- **ru** Русский: `Штамп`
- **tr** Türkçe: `Mühür`
- **ar** العربية: `ختم`
- **hi** हिन्दी: `मुहर`
- **mr** मराठी: `शिक्का`
- **ja** 日本語: `印章`
- **zh-Hans** 简体中文: `印章`

### `ws.frameKind.telegram`

- **en** (source, Gemini's): Telegram
- **es** Español: `Telegrama`
- **fr** Français: `Télégramme`
- **de** Deutsch: `Telegramm`
- **it** Italiano: `Telegramma`
- **pt** Português (Brazilian: needs a European rewrite): `Telegrama`
- **nl** Nederlands: `Telegram`
- **pl** Polski: `Telegram`
- **ru** Русский: `Телеграмма`
- **tr** Türkçe: `Telgraf`
- **ar** العربية: `برقية`
- **hi** हिन्दी: `तार (टेलीग्राम)`
- **mr** मराठी: `तार`
- **ja** 日本語: `電報`
- **zh-Hans** 简体中文: `电报`

### `ws.frameKind.waybill`

- **en** (source, Gemini's): Waybill
- **es** Español: `Carta de porte`
- **fr** Français: `Lettre de voiture`
- **de** Deutsch: `Frachtbrief`
- **it** Italiano: `Lettera di vettura`
- **pt** Português (Brazilian: needs a European rewrite): `Conhecimento de carga`
- **nl** Nederlands: `Vrachtbrief`
- **pl** Polski: `List przewozowy`
- **ru** Русский: `Накладная`
- **tr** Türkçe: `İrsaliye`
- **ar** العربية: `بوليصة شحن`
- **hi** हिन्दी: `माल-चालान`
- **mr** मराठी: `माल-पावती`
- **ja** 日本語: `送り状`
- **zh-Hans** 简体中文: `运单`

### `ws.gender`

- **en** (source, Gemini's): Gender
- **es** Español: `Género`
- **fr** Français: `Genre`
- **de** Deutsch: `Geschlecht`
- **it** Italiano: `Genere`
- **pt** Português (Brazilian: needs a European rewrite): `Gênero`
- **nl** Nederlands: `Geslacht`
- **pl** Polski: `Płeć`
- **ru** Русский: `Род`
- **tr** Türkçe: `Cinsiyet`
- **ar** العربية: `الجنس`
- **hi** हिन्दी: `लिंग`
- **mr** मराठी: `लिंग`
- **ja** 日本語: `性別`
- **zh-Hans** 简体中文: `性别`

### `ws.gender.any`

- **en** (source, Gemini's): Any
- **es** Español: `Cualquiera`
- **fr** Français: `Tous`
- **de** Deutsch: `Beliebig`
- **it** Italiano: `Qualsiasi`
- **pt** Português (Brazilian: needs a European rewrite): `Qualquer`
- **nl** Nederlands: `Alle`
- **pl** Polski: `Dowolna`
- **ru** Русский: `Любой`
- **tr** Türkçe: `Fark etmez`
- **ar** العربية: `الكل`
- **hi** हिन्दी: `कोई भी`
- **mr** मराठी: `कोणतेही`
- **ja** 日本語: `指定なし`
- **zh-Hans** 简体中文: `不限`

### `ws.gender.f`

- **en** (source, Gemini's): Feminine
- **es** Español: `Femenino`
- **fr** Français: `Féminin`
- **de** Deutsch: `Weiblich`
- **it** Italiano: `Femminile`
- **pt** Português (Brazilian: needs a European rewrite): `Feminino`
- **nl** Nederlands: `Vrouwelijk`
- **pl** Polski: `Żeńska`
- **ru** Русский: `Женский`
- **tr** Türkçe: `Kadın`
- **ar** العربية: `مؤنث`
- **hi** हिन्दी: `स्त्रीलिंग`
- **mr** मराठी: `स्त्रीलिंग`
- **ja** 日本語: `女性`
- **zh-Hans** 简体中文: `女性`

### `ws.gender.m`

- **en** (source, Gemini's): Masculine
- **es** Español: `Masculino`
- **fr** Français: `Masculin`
- **de** Deutsch: `Männlich`
- **it** Italiano: `Maschile`
- **pt** Português (Brazilian: needs a European rewrite): `Masculino`
- **nl** Nederlands: `Mannelijk`
- **pl** Polski: `Męska`
- **ru** Русский: `Мужской`
- **tr** Türkçe: `Erkek`
- **ar** العربية: `مذكر`
- **hi** हिन्दी: `पुल्लिंग`
- **mr** मराठी: `पुल्लिंग`
- **ja** 日本語: `男性`
- **zh-Hans** 简体中文: `男性`

### `ws.gender.n`

- **en** (source, Gemini's): Neutral
- **es** Español: `Neutro`
- **fr** Français: `Neutre`
- **de** Deutsch: `Neutral`
- **it** Italiano: `Neutro`
- **pt** Português (Brazilian: needs a European rewrite): `Neutro`
- **nl** Nederlands: `Neutraal`
- **pl** Polski: `Neutralna`
- **ru** Русский: `Нейтральный`
- **tr** Türkçe: `Nötr`
- **ar** العربية: `محايد`
- **hi** हिन्दी: `तटस्थ`
- **mr** मराठी: `तटस्थ`
- **ja** 日本語: `中立`
- **zh-Hans** 简体中文: `中性`

### `ws.generate`

- **en** (source, Gemini's): Generate
- **es** Español: `Generar`
- **fr** Français: `Générer`
- **de** Deutsch: `Erzeugen`
- **it** Italiano: `Genera`
- **pt** Português (Brazilian: needs a European rewrite): `Gerar`
- **nl** Nederlands: `Genereren`
- **pl** Polski: `Generuj`
- **ru** Русский: `Сгенерировать`
- **tr** Türkçe: `Üret`
- **ar** العربية: `توليد`
- **hi** हिन्दी: `बनाएँ`
- **mr** मराठी: `तयार करा`
- **ja** 日本語: `生成`
- **zh-Hans** 简体中文: `生成`

### `ws.genre`

- **en** (source, Gemini's): Genre
- **es** Español: `Género literario`
- **fr** Français: `Genre littéraire`
- **de** Deutsch: `Genre`
- **it** Italiano: `Genere`
- **pt** Português (Brazilian: needs a European rewrite): `Gênero`
- **nl** Nederlands: `Genre`
- **pl** Polski: `Gatunek`
- **ru** Русский: `Жанр`
- **tr** Türkçe: `Tür`
- **ar** العربية: `النوع الأدبي`
- **hi** हिन्दी: `विधा`
- **mr** मराठी: `साहित्यप्रकार`
- **ja** 日本語: `ジャンル`
- **zh-Hans** 简体中文: `题材`

### `ws.genrePlaceholder`

- **en** (source, Gemini's): e.g. maritime mystery, quiet realism
- **es** Español: `p. ej. misterio marítimo, realismo`
- **fr** Français: `ex. mystère maritime, réalisme`
- **de** Deutsch: `z. B. Seekrimi, Realismus`
- **it** Italiano: `es. giallo marittimo, realismo`
- **pt** Português (Brazilian: needs a European rewrite): `ex. mistério marítimo, realismo`
- **nl** Nederlands: `bijv. maritiem mysterie, realisme`
- **pl** Polski: `np. kryminał morski, realizm`
- **ru** Русский: `напр. морской детектив, реализм`
- **tr** Türkçe: `örn. deniz polisiyesi, gerçekçilik`
- **ar** العربية: `مثلاً: غموض بحري، واقعية`
- **hi** हिन्दी: `जैसे समुद्री रहस्य, यथार्थवाद`
- **mr** मराठी: `उदा. सागरी रहस्य, वास्तववाद`
- **ja** 日本語: `例：海洋ミステリー、写実小説`
- **zh-Hans** 简体中文: `例如：航海悬疑、写实`

### `ws.heading`

- **en** (source, Gemini's): Workshop
- **es** Español: `Taller`
- **fr** Français: `Atelier`
- **de** Deutsch: `Werkstatt`
- **it** Italiano: `Bottega`
- **pt** Português (Brazilian: needs a European rewrite): `Oficina`
- **nl** Nederlands: `Werkplaats`
- **pl** Polski: `Warsztat`
- **ru** Русский: `Мастерская`
- **tr** Türkçe: `Atölye`
- **ar** العربية: `الورشة`
- **hi** हिन्दी: `कार्यशाला`
- **mr** मराठी: `कार्यशाळा`
- **ja** 日本語: `工房`
- **zh-Hans** 简体中文: `工坊`

### `ws.imageMedium`

- **en** (source, Gemini's): Visual medium
- **es** Español: `Técnica visual`
- **fr** Français: `Médium visuel`
- **de** Deutsch: `Bildstil`
- **it** Italiano: `Tecnica visiva`
- **pt** Português (Brazilian: needs a European rewrite): `Técnica visual`
- **nl** Nederlands: `Beeldstijl`
- **pl** Polski: `Technika wizualna`
- **ru** Русский: `Художественная техника`
- **tr** Türkçe: `Görsel teknik`
- **ar** العربية: `الأسلوب البصري`
- **hi** हिन्दी: `दृश्य माध्यम`
- **mr** मराठी: `दृश्य माध्यम`
- **ja** 日本語: `表現技法`
- **zh-Hans** 简体中文: `画面媒介`

### `ws.imageMedium.ink-etching`

- **en** (source, Gemini's): Ink etching
- **es** Español: `Grabado en tinta`
- **fr** Français: `Eau-forte à l’encre`
- **de** Deutsch: `Tuschradierung`
- **it** Italiano: `Incisione a inchiostro`
- **pt** Português (Brazilian: needs a European rewrite): `Gravura a bico de pena`
- **nl** Nederlands: `Inktets`
- **pl** Polski: `Akwaforta tuszem`
- **ru** Русский: `Офорт тушью`
- **tr** Türkçe: `Mürekkep gravür`
- **ar** العربية: `حفر بالحبر`
- **hi** हिन्दी: `स्याही नक्काशी`
- **mr** मराठी: `शाई कोरीवकाम`
- **ja** 日本語: `インク銅版画`
- **zh-Hans** 简体中文: `钢笔蚀刻`

### `ws.imageMedium.linocut`

- **en** (source, Gemini's): Linocut print
- **es** Español: `Linograbado`
- **fr** Français: `Linogravure`
- **de** Deutsch: `Linolschnitt`
- **it** Italiano: `Linoleografia`
- **pt** Português (Brazilian: needs a European rewrite): `Linoleogravura`
- **nl** Nederlands: `Linosnede`
- **pl** Polski: `Linoryt`
- **ru** Русский: `Линогравюра`
- **tr** Türkçe: `Linol baskı`
- **ar** العربية: `طباعة لينو`
- **hi** हिन्दी: `लिनोकट प्रिंट`
- **mr** मराठी: `लिनोकट छपाई`
- **ja** 日本語: `リノカット版画`
- **zh-Hans** 简体中文: `亚麻油毡版画`

### `ws.imageMedium.oil-painting`

- **en** (source, Gemini's): Oil painting
- **es** Español: `Óleo`
- **fr** Français: `Peinture à l’huile`
- **de** Deutsch: `Ölgemälde`
- **it** Italiano: `Pittura a olio`
- **pt** Português (Brazilian: needs a European rewrite): `Pintura a óleo`
- **nl** Nederlands: `Olieverf`
- **pl** Polski: `Malarstwo olejne`
- **ru** Русский: `Масляная живопись`
- **tr** Türkçe: `Yağlı boya`
- **ar** العربية: `لوحة زيتية`
- **hi** हिन्दी: `तैल चित्र`
- **mr** मराठी: `तैलचित्र`
- **ja** 日本語: `油彩`
- **zh-Hans** 简体中文: `油画`

### `ws.imageMedium.photography`

- **en** (source, Gemini's): Archival photo
- **es** Español: `Foto de archivo`
- **fr** Français: `Photo d’archive`
- **de** Deutsch: `Archivfoto`
- **it** Italiano: `Foto d’archivio`
- **pt** Português (Brazilian: needs a European rewrite): `Foto de arquivo`
- **nl** Nederlands: `Archieffoto`
- **pl** Polski: `Zdjęcie archiwalne`
- **ru** Русский: `Архивное фото`
- **tr** Türkçe: `Arşiv fotoğrafı`
- **ar** العربية: `صورة أرشيفية`
- **hi** हिन्दी: `अभिलेखीय छायाचित्र`
- **mr** मराठी: `अभिलेखीय छायाचित्र`
- **ja** 日本語: `アーカイブ写真`
- **zh-Hans** 简体中文: `档案摄影`

### `ws.imageMedium.watercolor`

- **en** (source, Gemini's): Watercolor wash
- **es** Español: `Acuarela`
- **fr** Français: `Aquarelle`
- **de** Deutsch: `Aquarell`
- **it** Italiano: `Acquerello`
- **pt** Português (Brazilian: needs a European rewrite): `Aquarela`
- **nl** Nederlands: `Aquarel`
- **pl** Polski: `Akwarela`
- **ru** Русский: `Акварель`
- **tr** Türkçe: `Sulu boya`
- **ar** العربية: `ألوان مائية`
- **hi** हिन्दी: `जल रंग`
- **mr** मराठी: `जलरंग`
- **ja** 日本語: `水彩`
- **zh-Hans** 简体中文: `水彩淡彩`

### `ws.imageMedium.woodcut`

- **en** (source, Gemini's): Woodcut engraving
- **es** Español: `Xilografía`
- **fr** Français: `Gravure sur bois`
- **de** Deutsch: `Holzschnitt`
- **it** Italiano: `Xilografia`
- **pt** Português (Brazilian: needs a European rewrite): `Xilogravura`
- **nl** Nederlands: `Houtsnede`
- **pl** Polski: `Drzeworyt`
- **ru** Русский: `Ксилография`
- **tr** Türkçe: `Ahşap baskı`
- **ar** العربية: `حفر على الخشب`
- **hi** हिन्दी: `काष्ठ उत्कीर्णन`
- **mr** मराठी: `काष्ठकोरीव`
- **ja** 日本語: `木版画`
- **zh-Hans** 简体中文: `木刻版画`

### `ws.imageUse`

- **en** (source, Gemini's): Illustration use
- **es** Español: `Uso de ilustración`
- **fr** Français: `Usage d’illustration`
- **de** Deutsch: `Bildzweck`
- **it** Italiano: `Uso illustrazione`
- **pt** Português (Brazilian: needs a European rewrite): `Uso da ilustração`
- **nl** Nederlands: `Illustratiedoel`
- **pl** Polski: `Przeznaczenie obrazu`
- **ru** Русский: `Тип иллюстрации`
- **tr** Türkçe: `İllüstrasyon türü`
- **ar** العربية: `غرض الرسم`
- **hi** हिन्दी: `चित्र उपयोग`
- **mr** मराठी: `चित्र वापर`
- **ja** 日本語: `挿絵の用途`
- **zh-Hans** 简体中文: `插画用途`

### `ws.imageUse.chapter-plate`

- **en** (source, Gemini's): Chapter plate
- **es** Español: `Lámina de capítulo`
- **fr** Français: `Planche de chapitre`
- **de** Deutsch: `Kapiteltafel`
- **it** Italiano: `Tavola di capitolo`
- **pt** Português (Brazilian: needs a European rewrite): `Prancha de capítulo`
- **nl** Nederlands: `Hoofdstukplaat`
- **pl** Polski: `Plansza rozdziału`
- **ru** Русский: `Шмуцтитул главы`
- **tr** Türkçe: `Bölüm levhası`
- **ar** العربية: `لوحة فصل`
- **hi** हिन्दी: `अध्याय चित्रपट्ट`
- **mr** मराठी: `प्रकरण चित्रफलक`
- **ja** 日本語: `章扉プレート`
- **zh-Hans** 简体中文: `章首插图`

### `ws.imageUse.cover`

- **en** (source, Gemini's): Book cover
- **es** Español: `Portada`
- **fr** Français: `Couverture`
- **de** Deutsch: `Buchcover`
- **it** Italiano: `Copertina`
- **pt** Português (Brazilian: needs a European rewrite): `Capa do livro`
- **nl** Nederlands: `Boekomslag`
- **pl** Polski: `Okładka`
- **ru** Русский: `Обложка`
- **tr** Türkçe: `Kitap kapağı`
- **ar** العربية: `غلاف كتاب`
- **hi** हिन्दी: `पुस्तक आवरण`
- **mr** मराठी: `मुखपृष्ठ`
- **ja** 日本語: `表紙`
- **zh-Hans** 简体中文: `图书封面`

### `ws.imageUse.map`

- **en** (source, Gemini's): Map / plan
- **es** Español: `Mapa / plano`
- **fr** Français: `Carte / plan`
- **de** Deutsch: `Karte / Plan`
- **it** Italiano: `Mappa / pianta`
- **pt** Português (Brazilian: needs a European rewrite): `Mapa / planta`
- **nl** Nederlands: `Kaart / plattegrond`
- **pl** Polski: `Mapa / plan`
- **ru** Русский: `Карта / план`
- **tr** Türkçe: `Harita / plan`
- **ar** العربية: `خريطة / مخطط`
- **hi** हिन्दी: `मानचित्र / नक्शा`
- **mr** मराठी: `नकाशा / आराखडा`
- **ja** 日本語: `地図・見取り図`
- **zh-Hans** 简体中文: `地图 / 平面图`

### `ws.imageUse.portrait`

- **en** (source, Gemini's): Character portrait
- **es** Español: `Retrato de personaje`
- **fr** Français: `Portrait de personnage`
- **de** Deutsch: `Figurenporträt`
- **it** Italiano: `Ritratto personaggio`
- **pt** Português (Brazilian: needs a European rewrite): `Retrato de personagem`
- **nl** Nederlands: `Personageportret`
- **pl** Polski: `Portret postaci`
- **ru** Русский: `Портрет персонажа`
- **tr** Türkçe: `Karakter portresi`
- **ar** العربية: `بورتريه شخصية`
- **hi** हिन्दी: `पात्र चित्र`
- **mr** मराठी: `व्यक्तिचित्र`
- **ja** 日本語: `人物肖像`
- **zh-Hans** 简体中文: `人物肖像`

### `ws.imageUse.scene-illustration`

- **en** (source, Gemini's): Scene illustration
- **es** Español: `Ilustración de escena`
- **fr** Français: `Illustration de scène`
- **de** Deutsch: `Szenenillustration`
- **it** Italiano: `Illustrazione di scena`
- **pt** Português (Brazilian: needs a European rewrite): `Ilustração de cena`
- **nl** Nederlands: `Scène-illustratie`
- **pl** Polski: `Ilustracja sceny`
- **ru** Русский: `Иллюстрация сцены`
- **tr** Türkçe: `Sahne illüstrasyonu`
- **ar** العربية: `رسم مشهد`
- **hi** हिन्दी: `दृश्य चित्रण`
- **mr** मराठी: `प्रसंग चित्रण`
- **ja** 日本語: `場面イラスト`
- **zh-Hans** 简体中文: `场景插画`

### `ws.imageUse.vignette`

- **en** (source, Gemini's): Spot vignette
- **es** Español: `Viñeta`
- **fr** Français: `Vignette`
- **de** Deutsch: `Vignette`
- **it** Italiano: `Vignetta`
- **pt** Português (Brazilian: needs a European rewrite): `Vinheta`
- **nl** Nederlands: `Vignet`
- **pl** Polski: `Winieta`
- **ru** Русский: `Виньетка`
- **tr** Türkçe: `Vinyet`
- **ar** العربية: `زخرفة صغيرة`
- **hi** हिन्दी: `लघु विग्नेट`
- **mr** मराठी: `लघु विग्नेट`
- **ja** 日本語: `小さなカット`
- **zh-Hans** 简体中文: `装饰小图`

### `ws.insertFrame`

- **en** (source, Gemini's): Insert into current chapter
- **es** Español: `Insertar en el capítulo actual`
- **fr** Français: `Insérer dans le chapitre en cours`
- **de** Deutsch: `In aktuelles Kapitel einfügen`
- **it** Italiano: `Inserisci nel capitolo corrente`
- **pt** Português (Brazilian: needs a European rewrite): `Inserir no capítulo atual`
- **nl** Nederlands: `Invoegen in huidig hoofdstuk`
- **pl** Polski: `Wstaw do bieżącego rozdziału`
- **ru** Русский: `Вставить в текущую главу`
- **tr** Türkçe: `Geçerli bölüme yerleştir`
- **ar** العربية: `إدراج في الفصل الحالي`
- **hi** हिन्दी: `वर्तमान अध्याय में डालें`
- **mr** मराठी: `सध्याच्या प्रकरणात घाला`
- **ja** 日本語: `現在の章に挿入`
- **zh-Hans** 简体中文: `插入当前章节`

### `ws.insertImageBrief`

- **en** (source, Gemini's): Insert brief in chapter
- **es** Español: `Insertar ficha en el capítulo`
- **fr** Français: `Insérer le brief dans le chapitre`
- **de** Deutsch: `Briefing ins Kapitel einfügen`
- **it** Italiano: `Inserisci brief nel capitolo`
- **pt** Português (Brazilian: needs a European rewrite): `Inserir briefing no capítulo`
- **nl** Nederlands: `Briefing in hoofdstuk invoegen`
- **pl** Polski: `Wstaw opis do rozdziału`
- **ru** Русский: `Вставить бриф в главу`
- **tr** Türkçe: `Özeti bölüme ekle`
- **ar** العربية: `إدراج الملخص في الفصل`
- **hi** हिन्दी: `अध्याय में ब्रीफ़ जोड़ें`
- **mr** मराठी: `प्रकरणात ब्रीफ टाका`
- **ja** 日本語: `章にブリーフを挿入`
- **zh-Hans** 简体中文: `将图注插入章节`

### `ws.language`

- **en** (source, Gemini's): Book language
- **es** Español: `Idioma del libro`
- **fr** Français: `Langue du livre`
- **de** Deutsch: `Buchsprache`
- **it** Italiano: `Lingua del libro`
- **pt** Português (Brazilian: needs a European rewrite): `Idioma do livro`
- **nl** Nederlands: `Boektaal`
- **pl** Polski: `Język książki`
- **ru** Русский: `Язык книги`
- **tr** Türkçe: `Kitap dili`
- **ar** العربية: `لغة الكتاب`
- **hi** हिन्दी: `पुस्तक की भाषा`
- **mr** मराठी: `पुस्तकाची भाषा`
- **ja** 日本語: `本の言語`
- **zh-Hans** 简体中文: `图书语言`

### `ws.nameKind`

- **en** (source, Gemini's): Kind
- **es** Español: `Tipo`
- **fr** Français: `Type`
- **de** Deutsch: `Art`
- **it** Italiano: `Tipo`
- **pt** Português (Brazilian: needs a European rewrite): `Tipo`
- **nl** Nederlands: `Soort`
- **pl** Polski: `Rodzaj`
- **ru** Русский: `Тип`
- **tr** Türkçe: `Tür`
- **ar** العربية: `النوع`
- **hi** हिन्दी: `प्रकार`
- **mr** मराठी: `प्रकार`
- **ja** 日本語: `種類`
- **zh-Hans** 简体中文: `类型`

### `ws.nameKind.castle`

- **en** (source, Gemini's): Castle & estate
- **es** Español: `Castillo y finca`
- **fr** Français: `Château & domaine`
- **de** Deutsch: `Burg & Anwesen`
- **it** Italiano: `Castello e tenuta`
- **pt** Português (Brazilian: needs a European rewrite): `Castelo e solar`
- **nl** Nederlands: `Kasteel & landgoed`
- **pl** Polski: `Zamek i dwór`
- **ru** Русский: `Замок и поместье`
- **tr** Türkçe: `Kale ve malikâne`
- **ar** العربية: `قلعة وقصر`
- **hi** हिन्दी: `किला और हवेली`
- **mr** मराठी: `किल्ला आणि वाडा`
- **ja** 日本語: `城・屋敷`
- **zh-Hans** 简体中文: `城堡与庄园`

### `ws.nameKind.organization`

- **en** (source, Gemini's): Organization
- **es** Español: `Organización`
- **fr** Français: `Organisation`
- **de** Deutsch: `Organisation`
- **it** Italiano: `Organizzazione`
- **pt** Português (Brazilian: needs a European rewrite): `Organização`
- **nl** Nederlands: `Organisatie`
- **pl** Polski: `Organizacja`
- **ru** Русский: `Организация`
- **tr** Türkçe: `Örgüt`
- **ar** العربية: `منظمة`
- **hi** हिन्दी: `संगठन`
- **mr** मराठी: `संघटना`
- **ja** 日本語: `組織・ギルド`
- **zh-Hans** 简体中文: `组织与公会`

### `ws.nameKind.person`

- **en** (source, Gemini's): Person
- **es** Español: `Persona`
- **fr** Français: `Personne`
- **de** Deutsch: `Person`
- **it** Italiano: `Persona`
- **pt** Português (Brazilian: needs a European rewrite): `Pessoa`
- **nl** Nederlands: `Persoon`
- **pl** Polski: `Osoba`
- **ru** Русский: `Персонаж`
- **tr** Türkçe: `Kişi`
- **ar** العربية: `شخص`
- **hi** हिन्दी: `व्यक्ति`
- **mr** मराठी: `व्यक्ती`
- **ja** 日本語: `人名`
- **zh-Hans** 简体中文: `人名`

### `ws.nameKind.place`

- **en** (source, Gemini's): Place
- **es** Español: `Lugar`
- **fr** Français: `Lieu`
- **de** Deutsch: `Ort`
- **it** Italiano: `Luogo`
- **pt** Português (Brazilian: needs a European rewrite): `Lugar`
- **nl** Nederlands: `Plaats`
- **pl** Polski: `Miejsce`
- **ru** Русский: `Место`
- **tr** Türkçe: `Yer`
- **ar** العربية: `مكان`
- **hi** हिन्दी: `स्थान`
- **mr** मराठी: `ठिकाण`
- **ja** 日本語: `地名`
- **zh-Hans** 简体中文: `地名`

### `ws.nameKind.ship`

- **en** (source, Gemini's): Ship
- **es** Español: `Barco`
- **fr** Français: `Navire`
- **de** Deutsch: `Schiff`
- **it** Italiano: `Nave`
- **pt** Português (Brazilian: needs a European rewrite): `Navio`
- **nl** Nederlands: `Schip`
- **pl** Polski: `Statek`
- **ru** Русский: `Корабль`
- **tr** Türkçe: `Gemi`
- **ar** العربية: `سفينة`
- **hi** हिन्दी: `जहाज़`
- **mr** मराठी: `जहाज`
- **ja** 日本語: `船名`
- **zh-Hans** 简体中文: `船只`

### `ws.nameKind.tavern`

- **en** (source, Gemini's): Inn & tavern
- **es** Español: `Posada y taberna`
- **fr** Français: `Auberge & taverne`
- **de** Deutsch: `Gasthaus & Taverne`
- **it** Italiano: `Locanda e taverna`
- **pt** Português (Brazilian: needs a European rewrite): `Estalagem e taberna`
- **nl** Nederlands: `Herberg & taverne`
- **pl** Polski: `Karczma i gospoda`
- **ru** Русский: `Трактир и таверна`
- **tr** Türkçe: `Han ve meyhane`
- **ar** العربية: `نُزُل وحانة`
- **hi** हिन्दी: `सराय और मदिरालय`
- **mr** मराठी: `खाणावळ आणि सराय`
- **ja** 日本語: `宿屋・酒場`
- **zh-Hans** 简体中文: `旅馆与酒馆`

### `ws.noActiveSection`

- **en** (source, Gemini's): Open a chapter first to attach or insert.
- **es** Español: `Abre un capítulo primero para adjuntar o insertar.`
- **fr** Français: `Ouvrez d’abord un chapitre pour joindre ou insérer.`
- **de** Deutsch: `Öffne zuerst ein Kapitel zum Anhängen oder Einfügen.`
- **it** Italiano: `Apri prima un capitolo per allegare o inserire.`
- **pt** Português (Brazilian: needs a European rewrite): `Abra um capítulo primeiro para anexar ou inserir.`
- **nl** Nederlands: `Open eerst een hoofdstuk om te koppelen of in te voegen.`
- **pl** Polski: `Najpierw otwórz rozdział, aby dołączyć lub wstawić.`
- **ru** Русский: `Сначала откройте главу, чтобы прикрепить или вставить.`
- **tr** Türkçe: `Eklemek veya yerleştirmek için önce bir bölüm açın.`
- **ar** العربية: `افتح فصلاً أولاً للإرفاق أو الإدراج.`
- **hi** हिन्दी: `जोड़ने या डालने के लिए पहले कोई अध्याय खोलें।`
- **mr** मराठी: `जोडण्यासाठी किंवा घालण्यासाठी आधी एक प्रकरण उघडा.`
- **ja** 日本語: `挿入・添付するには先に章を開いてください。`
- **zh-Hans** 简体中文: `请先打开一个章节再附加或插入。`

### `ws.premise`

- **en** (source, Gemini's): Premise / focus
- **es** Español: `Premisa / enfoque`
- **fr** Français: `Prémisse / angle`
- **de** Deutsch: `Prämisse / Fokus`
- **it** Italiano: `Premessa / tema`
- **pt** Português (Brazilian: needs a European rewrite): `Premissa / foco`
- **nl** Nederlands: `Premisse / focus`
- **pl** Polski: `Założenie / wątek`
- **ru** Русский: `Завязка / фокус`
- **tr** Türkçe: `Önerme / odak`
- **ar** العربية: `الفكرة / المحور`
- **hi** हिन्दी: `आधार / केंद्र`
- **mr** मराठी: `मूळ कल्पना / केंद्र`
- **ja** 日本語: `前提・焦点`
- **zh-Hans** 简体中文: `前提 / 焦点`

### `ws.premisePlaceholder`

- **en** (source, Gemini's): e.g. a customs ledger with one missing page
- **es** Español: `p. ej. un registro de aduanas sin una página`
- **fr** Français: `ex. un registre douanier amputé d’une page`
- **de** Deutsch: `z. B. ein Zollbuch mit einer fehlenden Seite`
- **it** Italiano: `es. un registro doganale con una pagina mancante`
- **pt** Português (Brazilian: needs a European rewrite): `ex. um livro de alfândega sem uma página`
- **nl** Nederlands: `bijv. een douaneregister met een ontbrekende pagina`
- **pl** Polski: `np. rejestr celny bez jednej strony`
- **ru** Русский: `напр. таможенный журнал без одной страницы`
- **tr** Türkçe: `örn. bir sayfası eksik gümrük defteri`
- **ar** العربية: `مثلاً: سجل جمركي تنقصه صفحة واحدة`
- **hi** हिन्दी: `जैसे एक पन्ना गायब वाला सीमा-शुल्क बहीखाता`
- **mr** मराठी: `उदा. एक पान गहाळ असलेली जकात नोंदवही`
- **ja** 日本語: `例：1ページだけ破られた税関台帳`
- **zh-Hans** 简体中文: `例如：缺了一页的海关账簿`

### `ws.promptKind`

- **en** (source, Gemini's): Prompt type
- **es** Español: `Tipo de consigna`
- **fr** Français: `Type de piste`
- **de** Deutsch: `Impulsart`
- **it** Italiano: `Tipo di spunto`
- **pt** Português (Brazilian: needs a European rewrite): `Tipo de proposta`
- **nl** Nederlands: `Prompttype`
- **pl** Polski: `Typ inspiracji`
- **ru** Русский: `Тип подсказки`
- **tr** Türkçe: `İstem türü`
- **ar** العربية: `نوع المقترح`
- **hi** हिन्दी: `संकेत प्रकार`
- **mr** मराठी: `कल्पना प्रकार`
- **ja** 日本語: `プロンプトの種類`
- **zh-Hans** 简体中文: `提示类型`

### `ws.promptKind.conflict`

- **en** (source, Gemini's): Conflict
- **es** Español: `Conflicto`
- **fr** Français: `Conflit`
- **de** Deutsch: `Konflikt`
- **it** Italiano: `Conflitto`
- **pt** Português (Brazilian: needs a European rewrite): `Conflito`
- **nl** Nederlands: `Conflict`
- **pl** Polski: `Konflikt`
- **ru** Русский: `Конфликт`
- **tr** Türkçe: `Çatışma`
- **ar** العربية: `صراع`
- **hi** हिन्दी: `द्वंद्व`
- **mr** मराठी: `संघर्ष`
- **ja** 日本語: `対立`
- **zh-Hans** 简体中文: `冲突`

### `ws.promptKind.dialogue`

- **en** (source, Gemini's): Dialogue
- **es** Español: `Diálogo`
- **fr** Français: `Dialogue`
- **de** Deutsch: `Dialog`
- **it** Italiano: `Dialogo`
- **pt** Português (Brazilian: needs a European rewrite): `Diálogo`
- **nl** Nederlands: `Dialoog`
- **pl** Polski: `Dialog`
- **ru** Русский: `Диалог`
- **tr** Türkçe: `Diyalog`
- **ar** العربية: `حوار`
- **hi** हिन्दी: `संवाद`
- **mr** मराठी: `संवाद`
- **ja** 日本語: `対話`
- **zh-Hans** 简体中文: `对话`

### `ws.promptKind.next-book`

- **en** (source, Gemini's): Next book / Sequel
- **es** Español: `Próximo libro / Secuela`
- **fr** Français: `Prochain livre / Suite`
- **de** Deutsch: `Nächstes Buch / Fortsetzung`
- **it** Italiano: `Prossimo libro / Seguito`
- **pt** Português (Brazilian: needs a European rewrite): `Próximo livro / Continuação`
- **nl** Nederlands: `Volgende boek / Vervolg`
- **pl** Polski: `Kolejna książka / Kontynuacja`
- **ru** Русский: `Следующая книга / Сиквел`
- **tr** Türkçe: `Sonraki kitap / Devam`
- **ar** العربية: `الكتاب التالي / جزء ثانٍ`
- **hi** हिन्दी: `अगली पुस्तक / सीक्वल`
- **mr** मराठी: `पुढील पुस्तक / उत्तरार्ध`
- **ja** 日本語: `次巻／続編`
- **zh-Hans** 简体中文: `下一本书 / 续集`

### `ws.promptKind.next-story`

- **en** (source, Gemini's): Next story / Standalone
- **es** Español: `Nueva historia / Independiente`
- **fr** Français: `Nouvelle histoire / Indépendant`
- **de** Deutsch: `Nächste Geschichte / Einzelband`
- **it** Italiano: `Nuova storia / Autoconclusivo`
- **pt** Português (Brazilian: needs a European rewrite): `Próxima história / Volume único`
- **nl** Nederlands: `Volgende verhaal / Losstaand`
- **pl** Polski: `Nowa historia / Osobna powieść`
- **ru** Русский: `Новая история / Отдельная книга`
- **tr** Türkçe: `Yeni hikâye / Bağımsız`
- **ar** العربية: `قصة جديدة / عمل مستقل`
- **hi** हिन्दी: `नई कहानी / स्वतंत्र`
- **mr** मराठी: `नवी कथा / स्वतंत्र`
- **ja** 日本語: `次の物語／単巻新作`
- **zh-Hans** 简体中文: `新故事 / 独立新作`

### `ws.promptKind.opening`

- **en** (source, Gemini's): Opening
- **es** Español: `Inicio`
- **fr** Français: `Ouverture`
- **de** Deutsch: `Einstieg`
- **it** Italiano: `Incipit`
- **pt** Português (Brazilian: needs a European rewrite): `Abertura`
- **nl** Nederlands: `Opening`
- **pl** Polski: `Otwarcie`
- **ru** Русский: `Начало`
- **tr** Türkçe: `Açılış`
- **ar** العربية: `مطلع`
- **hi** हिन्दी: `प्रारंभ`
- **mr** मराठी: `सुरुवात`
- **ja** 日本語: `書き出し`
- **zh-Hans** 简体中文: `开头`

### `ws.promptKind.scene`

- **en** (source, Gemini's): Scene
- **es** Español: `Escena`
- **fr** Français: `Scène`
- **de** Deutsch: `Szene`
- **it** Italiano: `Scena`
- **pt** Português (Brazilian: needs a European rewrite): `Cena`
- **nl** Nederlands: `Scène`
- **pl** Polski: `Scena`
- **ru** Русский: `Сцена`
- **tr** Türkçe: `Sahne`
- **ar** العربية: `مشهد`
- **hi** हिन्दी: `दृश्य`
- **mr** मराठी: `प्रसंग`
- **ja** 日本語: `場面`
- **zh-Hans** 简体中文: `场景`

### `ws.promptKind.twist`

- **en** (source, Gemini's): Twist
- **es** Español: `Giro`
- **fr** Français: `Rebondissement`
- **de** Deutsch: `Wendung`
- **it** Italiano: `Svolta`
- **pt** Português (Brazilian: needs a European rewrite): `Reviravolta`
- **nl** Nederlands: `Wending`
- **pl** Polski: `Zwrot akcji`
- **ru** Русский: `Поворот`
- **tr** Türkçe: `Ters köşe`
- **ar** العربية: `مفاجأة`
- **hi** हिन्दी: `मोड़`
- **mr** मराठी: `वळण`
- **ja** 日本語: `転換`
- **zh-Hans** 简体中文: `反转`

### `ws.promptKind.world`

- **en** (source, Gemini's): World-building
- **es** Español: `Mundo`
- **fr** Français: `Univers`
- **de** Deutsch: `Weltbau`
- **it** Italiano: `Mondo`
- **pt** Português (Brazilian: needs a European rewrite): `Mundo`
- **nl** Nederlands: `Wereldbouw`
- **pl** Polski: `Światotwórstwo`
- **ru** Русский: `Мир`
- **tr** Türkçe: `Dünya kurma`
- **ar** العربية: `بناء عالم`
- **hi** हिन्दी: `विश्व-निर्माण`
- **mr** मराठी: `विश्वनिर्मिती`
- **ja** 日本語: `世界設定`
- **zh-Hans** 简体中文: `世界观`

### `ws.reject`

- **en** (source, Gemini's): Dismiss
- **es** Español: `Descartar`
- **fr** Français: `Écarter`
- **de** Deutsch: `Verwerfen`
- **it** Italiano: `Scarta`
- **pt** Português (Brazilian: needs a European rewrite): `Descartar`
- **nl** Nederlands: `Negeren`
- **pl** Polski: `Odrzuć`
- **ru** Русский: `Отклонить`
- **tr** Türkçe: `Vazgeç`
- **ar** العربية: `استبعاد`
- **hi** हिन्दी: `हटाएँ`
- **mr** मराठी: `वगळा`
- **ja** 日本語: `却下`
- **zh-Hans** 简体中文: `忽略`

### `ws.remove`

- **en** (source, Gemini's): Remove
- **es** Español: `Quitar`
- **fr** Français: `Retirer`
- **de** Deutsch: `Entfernen`
- **it** Italiano: `Rimuovi`
- **pt** Português (Brazilian: needs a European rewrite): `Remover`
- **nl** Nederlands: `Verwijderen`
- **pl** Polski: `Usuń`
- **ru** Русский: `Удалить`
- **tr** Türkçe: `Kaldır`
- **ar** العربية: `إزالة`
- **hi** हिन्दी: `निकालें`
- **mr** मराठी: `काढा`
- **ja** 日本語: `削除`
- **zh-Hans** 简体中文: `移除`

### `ws.saveToNotebook`

- **en** (source, Gemini's): Save to Notebook
- **es** Español: `Guardar en el Cuaderno`
- **fr** Français: `Enregistrer dans le Carnet`
- **de** Deutsch: `Im Notizbuch speichern`
- **it** Italiano: `Salva nel Taccuino`
- **pt** Português (Brazilian: needs a European rewrite): `Salvar no Caderno`
- **nl** Nederlands: `Opslaan in Notitieboek`
- **pl** Polski: `Zapisz w Notatniku`
- **ru** Русский: `В записную книжку`
- **tr** Türkçe: `Deftere kaydet`
- **ar** العربية: `حفظ في الدفتر`
- **hi** हिन्दी: `नोटबुक में सहेजें`
- **mr** मराठी: `वहीत जतन करा`
- **ja** 日本語: `ノートに保存`
- **zh-Hans** 简体中文: `存入笔记本`

### `ws.savedEmpty`

- **en** (source, Gemini's): Nothing accepted here yet.
- **es** Español: `Todavía no hay elementos aceptados aquí.`
- **fr** Français: `Rien d’accepté ici pour l’instant.`
- **de** Deutsch: `Hier wurde noch nichts übernommen.`
- **it** Italiano: `Nessun elemento accettato qui.`
- **pt** Português (Brazilian: needs a European rewrite): `Nada aceito aqui ainda.`
- **nl** Nederlands: `Nog niets geaccepteerd.`
- **pl** Polski: `Jeszcze nic tu nie zaakceptowano.`
- **ru** Русский: `Пока ничего не принято.`
- **tr** Türkçe: `Burada henüz kabul edilen yok.`
- **ar** العربية: `لم يُقبل أي عنصر هنا بعد.`
- **hi** हिन्दी: `यहाँ अभी कुछ स्वीकृत नहीं है।`
- **mr** मराठी: `इथे अजून काही स्वीकारलेले नाही.`
- **ja** 日本語: `まだ採用された項目はありません。`
- **zh-Hans** 简体中文: `此处尚无已采纳条目。`

### `ws.savedHeading`

- **en** (source, Gemini's): Saved in this book
- **es** Español: `Guardado en este libro`
- **fr** Français: `Enregistré dans ce livre`
- **de** Deutsch: `In diesem Buch gespeichert`
- **it** Italiano: `Salvati in questo libro`
- **pt** Português (Brazilian: needs a European rewrite): `Salvos neste livro`
- **nl** Nederlands: `Opgeslagen in dit boek`
- **pl** Polski: `Zapisane w tej książce`
- **ru** Русский: `Сохранено в этой книге`
- **tr** Türkçe: `Bu kitapta kayıtlı`
- **ar** العربية: `المحفوظ في هذا الكتاب`
- **hi** हिन्दी: `इस पुस्तक में सहेजा गया`
- **mr** मराठी: `या पुस्तकात जतन केलेले`
- **ja** 日本語: `この本に保存済み`
- **zh-Hans** 简体中文: `本书已保存`

### `ws.savedToNotebook`

- **en** (source, Gemini's): Saved to Notebook
- **es** Español: `Guardado en el Cuaderno`
- **fr** Français: `Enregistré dans le Carnet`
- **de** Deutsch: `Im Notizbuch gespeichert`
- **it** Italiano: `Salvato nel Taccuino`
- **pt** Português (Brazilian: needs a European rewrite): `Salvo no Caderno`
- **nl** Nederlands: `Opgeslagen in Notitieboek`
- **pl** Polski: `Zapisano w Notatniku`
- **ru** Русский: `Сохранено в книжку`
- **tr** Türkçe: `Deftere kaydedildi`
- **ar** العربية: `حُفظ في الدفتر`
- **hi** हिन्दी: `नोटबुक में सहेजा गया`
- **mr** मराठी: `वहीत जतन झाले`
- **ja** 日本語: `ノートに保存しました`
- **zh-Hans** 简体中文: `已存入笔记本`

### `ws.seed`

- **en** (source, Gemini's): Seed
- **es** Español: `Semilla`
- **fr** Français: `Graine`
- **de** Deutsch: `Seed`
- **it** Italiano: `Seme`
- **pt** Português (Brazilian: needs a European rewrite): `Semente`
- **nl** Nederlands: `Seed`
- **pl** Polski: `Ziarno`
- **ru** Русский: `Зерно`
- **tr** Türkçe: `Tohum`
- **ar** العربية: `البذرة`
- **hi** हिन्दी: `बीज`
- **mr** मराठी: `बीज`
- **ja** 日本語: `シード`
- **zh-Hans** 简体中文: `种子`

### `ws.sub.chapters`

- **en** (source, Gemini's): Chapter names
- **es** Español: `Capítulos`
- **fr** Français: `Chapitres`
- **de** Deutsch: `Kapiteltitel`
- **it** Italiano: `Titoli capitolo`
- **pt** Português (Brazilian: needs a European rewrite): `Capítulos`
- **nl** Nederlands: `Hoofdstuktitels`
- **pl** Polski: `Rozdziały`
- **ru** Русский: `Названия глав`
- **tr** Türkçe: `Bölüm adları`
- **ar** العربية: `عناوين الفصول`
- **hi** हिन्दी: `अध्याय नाम`
- **mr** मराठी: `प्रकरण नावे`
- **ja** 日本語: `章タイトル`
- **zh-Hans** 简体中文: `章节名`

### `ws.sub.epigraphs`

- **en** (source, Gemini's): Epigraphs
- **es** Español: `Epígrafes`
- **fr** Français: `Épigraphes`
- **de** Deutsch: `Mottos`
- **it** Italiano: `Epigrafi`
- **pt** Português (Brazilian: needs a European rewrite): `Epígrafes`
- **nl** Nederlands: `Motto’s`
- **pl** Polski: `Motta`
- **ru** Русский: `Эпиграфы`
- **tr** Türkçe: `Epigraflar`
- **ar** العربية: `الاستهلالات`
- **hi** हिन्दी: `पुरोवाक्य`
- **mr** मराठी: `पुरोवाक्ये`
- **ja** 日本語: `エピグラフ`
- **zh-Hans** 简体中文: `题辞`

### `ws.sub.frames`

- **en** (source, Gemini's): Frames
- **es** Español: `Documentos`
- **fr** Français: `Documents`
- **de** Deutsch: `Dokumente`
- **it** Italiano: `Documenti`
- **pt** Português (Brazilian: needs a European rewrite): `Documentos`
- **nl** Nederlands: `Documenten`
- **pl** Polski: `Dokumenty`
- **ru** Русский: `Документы`
- **tr** Türkçe: `Belgeler`
- **ar** العربية: `الوثائق`
- **hi** हिन्दी: `दस्तावेज़`
- **mr** मराठी: `कागदपत्रे`
- **ja** 日本語: `文書枠`
- **zh-Hans** 简体中文: `文书`

### `ws.sub.images`

- **en** (source, Gemini's): Image prompts
- **es** Español: `Imágenes`
- **fr** Français: `Prompts image`
- **de** Deutsch: `Bild-Prompts`
- **it** Italiano: `Prompt immagine`
- **pt** Português (Brazilian: needs a European rewrite): `Prompts imagem`
- **nl** Nederlands: `Beeldprompts`
- **pl** Polski: `Prompty graficzne`
- **ru** Русский: `Промпты изображений`
- **tr** Türkçe: `Görsel istemleri`
- **ar** العربية: `أوصاف الصور`
- **hi** हिन्दी: `चित्र प्रॉम्प्ट`
- **mr** मराठी: `चित्र प्रॉम्प्ट`
- **ja** 日本語: `画像プロンプト`
- **zh-Hans** 简体中文: `图像提示`

### `ws.sub.names`

- **en** (source, Gemini's): Names
- **es** Español: `Nombres`
- **fr** Français: `Noms`
- **de** Deutsch: `Namen`
- **it** Italiano: `Nomi`
- **pt** Português (Brazilian: needs a European rewrite): `Nomes`
- **nl** Nederlands: `Namen`
- **pl** Polski: `Nazwy`
- **ru** Русский: `Имена`
- **tr** Türkçe: `Adlar`
- **ar** العربية: `الأسماء`
- **hi** हिन्दी: `नाम`
- **mr** मराठी: `नावे`
- **ja** 日本語: `名前`
- **zh-Hans** 简体中文: `名称`

### `ws.sub.prompts`

- **en** (source, Gemini's): Writing prompts
- **es** Español: `Consignas`
- **fr** Français: `Amorces`
- **de** Deutsch: `Schreibimpulse`
- **it** Italiano: `Spunti scrittura`
- **pt** Português (Brazilian: needs a European rewrite): `Prompts escrita`
- **nl** Nederlands: `Schrijfprompts`
- **pl** Polski: `Prompty pisarskie`
- **ru** Русский: `Промпты текста`
- **tr** Türkçe: `Yazma istemleri`
- **ar** العربية: `محفزات الكتابة`
- **hi** हिन्दी: `लेखन प्रॉम्प्ट`
- **mr** मराठी: `लेखन प्रॉम्प्ट`
- **ja** 日本語: `執筆プロンプト`
- **zh-Hans** 简体中文: `写作提示`

### `ws.sub.titles`

- **en** (source, Gemini's): Book titles
- **es** Español: `Títulos de libro`
- **fr** Français: `Titres de livre`
- **de** Deutsch: `Buchtitel`
- **it** Italiano: `Titoli di libro`
- **pt** Português (Brazilian: needs a European rewrite): `Títulos de livro`
- **nl** Nederlands: `Boektitels`
- **pl** Polski: `Tytuły książek`
- **ru** Русский: `Названия книг`
- **tr** Türkçe: `Kitap adları`
- **ar** العربية: `عناوين الكتب`
- **hi** हिन्दी: `पुस्तक शीर्षक`
- **mr** मराठी: `पुस्तक शीर्षके`
- **ja** 日本語: `書名タイトル`
- **zh-Hans** 简体中文: `书名灵感`

### `ws.subtitle`

- **en** (source, Gemini's): Generate names, book titles, chapter names, epigraphs, fictional documents, writing prompts (including sequel & next-story ideas), and image prompts. Accepted items stay in your book.
- **es** Español: `Genera nombres, títulos de capítulo, epígrafes, documentos ficticios, consignas de escritura e ideas de imagen. Lo aceptado se guarda en tu libro.`
- **fr** Français: `Générez des noms, titres de chapitre, épigraphes, documents fictifs, amorces d’écriture et prompts d’image. Ce que vous acceptez reste dans votre livre.`
- **de** Deutsch: `Erzeuge Namen, Kapiteltitel, Epigraphen, fiktive Dokumente, Schreibimpulse und Bild-Prompts. Angenommenes bleibt in deinem Buch.`
- **it** Italiano: `Genera nomi, titoli di capitolo, epigrafi, documenti fittizi, spunti di scrittura e prompt immagine. Ciò che accetti resta nel libro.`
- **pt** Português (Brazilian: needs a European rewrite): `Gere nomes, títulos de capítulo, epígrafes, documentos fictícios, prompts de escrita e prompts de imagem. O que aceitar fica no livro.`
- **nl** Nederlands: `Genereer namen, hoofdstuktitels, epigrafen, fictieve documenten, schrijfprompts en beeldprompts. Geaccepteerde items blijven in je boek.`
- **pl** Polski: `Generuj imiona, tytuły rozdziałów, motta, fikcyjne dokumenty, podpowiedzi pisarskie i prompty graficzne. Zaakceptowane zostają w książce.`
- **ru** Русский: `Генерируйте имена, названия глав, эпиграфы, вымышленные документы, писательские и графические промпты. Принятое сохраняется в книге.`
- **tr** Türkçe: `İsimler, bölüm başlıkları, epigraflar, kurgusal belgeler, yazma istemleri ve görsel istemleri üretin. Kabul edilenler kitabınızda kalır.`
- **ar** العربية: `أنشئ أسماء وعناوين فصول ومقدمات ووثائق خيالية ومحفزات كتابة وأوصاف صور. ما تقبله يُحفظ داخل كتابك.`
- **hi** हिन्दी: `नाम, अध्याय शीर्षक, पुरोवाक्य, काल्पनिक दस्तावेज़, लेखन प्रॉम्प्ट और चित्र प्रॉम्प्ट बनाएँ। स्वीकृत आइटम आपकी पुस्तक में सहेजे जाते हैं।`
- **mr** मराठी: `नावे, प्रकरण शीर्षके, पुरोवचने, काल्पनिक दस्तऐवज, लेखन प्रॉम्प्ट आणि चित्र प्रॉम्प्ट तयार करा. स्वीकारलेल्या नोंदी तुमच्या पुस्तकात राहतात.`
- **ja** 日本語: `人名・地名、章タイトル、エピグラフ、架空文書、執筆プロンプト、画像プロンプトを生成します。採用した項目は本に保存されます。`
- **zh-Hans** 简体中文: `生成人名地名、章节名、题词、虚构文书、写作提示和图像提示。已采纳的内容会保存在本书中。`

### `ws.tab`

- **en** (source, Gemini's): Workshop
- **es** Español: `Taller`
- **fr** Français: `Atelier`
- **de** Deutsch: `Werkstatt`
- **it** Italiano: `Bottega`
- **pt** Português (Brazilian: needs a European rewrite): `Oficina`
- **nl** Nederlands: `Werkplaats`
- **pl** Polski: `Warsztat`
- **ru** Русский: `Мастерская`
- **tr** Türkçe: `Atölye`
- **ar** العربية: `الورشة`
- **hi** हिन्दी: `कार्यशाला`
- **mr** मराठी: `कार्यशाळा`
- **ja** 日本語: `工房`
- **zh-Hans** 简体中文: `工坊`

### `ws.taglineLabel`

- **en** (source, Gemini's): Tagline
- **es** Español: `Lema`
- **fr** Français: `Accroche`
- **de** Deutsch: `Unterzeile`
- **it** Italiano: `Frase di lancio`
- **pt** Português (Brazilian: needs a European rewrite): `Frase de capa`
- **nl** Nederlands: `Slagzin`
- **pl** Polski: `Hasło`
- **ru** Русский: `Слоган`
- **tr** Türkçe: `Tanıtım cümlesi`
- **ar** العربية: `عبارة الغلاف`
- **hi** हिन्दी: `टैगलाइन`
- **mr** मराठी: `टॅगलाइन`
- **ja** 日本語: `キャッチコピー`
- **zh-Hans** 简体中文: `腰封语`

### `ws.tip.applyBookTitle`

- **en** (source, Gemini's): Sets this title (and subtitle, if included) as your book’s title in Metadata and Cover.
- **es** Español: `Establece este título (y subtítulo, si tiene) como título de tu libro en Metadatos y Portada.`
- **fr** Français: `Définit ce titre (et sous-titre éventuel) comme titre du livre dans Métadonnées et Couverture.`
- **de** Deutsch: `Setzt diesen Titel (und ggf. Untertitel) als Buchtitel in Metadaten und Cover.`
- **it** Italiano: `Imposta questo titolo (e sottotitolo se presente) come titolo del libro in Metadati e Copertina.`
- **pt** Português (Brazilian: needs a European rewrite): `Define este título (e subtítulo, se houver) como título do seu livro em Metadados e Capa.`
- **nl** Nederlands: `Stelt deze titel (en eventuele ondertitel) in als boektitel in Metagegevens en Omslag.`
- **pl** Polski: `Ustawia ten tytuł (i podtytuł, jeśli jest) jako tytuł książki w Metadanych i Okładce.`
- **ru** Русский: `Устанавливает это название (и подзаголовок, если есть) как название книги в метаданных и на обложке.`
- **tr** Türkçe: `Bu başlığı (ve varsa alt başlığı) Meta Veriler ve Kapak için kitap adı yapar.`
- **ar** العربية: `يعيّن هذا العنوان (والعنوان الفرعي إن وُجد) كعنوان لكتابك في البيانات والغلاف.`
- **hi** हिन्दी: `इस शीर्षक (और उपशीर्षक, यदि हो) को मेटाडेटा और कवर में आपकी पुस्तक का शीर्षक बनाता है।`
- **mr** मराठी: `हे शीर्षक (आणि उपशीर्षक असल्यास) मेटाडेटा आणि मुखपृष्ठात पुस्तकाचे शीर्षक म्हणून सेट करते.`
- **ja** 日本語: `このタイトル（および副題）を書誌情報と表紙のタイトルに設定します。`
- **zh-Hans** 简体中文: `将此标题（及副标题）设为元数据与封面中的书名。`

### `ws.tip.applyChapter`

- **en** (source, Gemini's): Replaces the active chapter title (and subtitle, if included) directly in your manuscript.
- **es** Español: `Sustituye el título (y subtítulo si lo tiene) del capítulo activo directamente en tu manuscrito.`
- **fr** Français: `Remplace directement le titre (et le sous-titre éventuel) du chapitre actif dans votre manuscrit.`
- **de** Deutsch: `Ersetzt Titel (und ggf. Untertitel) des aktiven Kapitels direkt im Manuskript.`
- **it** Italiano: `Sostituisce direttamente titolo (e sottotitolo se presente) del capitolo attivo nel manoscritto.`
- **pt** Português (Brazilian: needs a European rewrite): `Substitui o título (e subtítulo, se houver) do capítulo ativo diretamente no manuscrito.`
- **nl** Nederlands: `Vervangt de titel (en eventuele ondertitel) van het actieve hoofdstuk direct in je manuscript.`
- **pl** Polski: `Podmienia tytuł (oraz ewentualny podtytuł) aktywnego rozdziału bezpośrednio w rękopisie.`
- **ru** Русский: `Заменяет заголовок (и подзаголовок, если есть) активной главы прямо в рукописи.`
- **tr** Türkçe: `Etkin bölümün başlığını (ve varsa alt başlığını) doğrudan taslağınızda günceller.`
- **ar** العربية: `يستبدل عنوان الفصل النشط (وعنوانه الفرعي إن وجد) مباشرة في مخطوطتك.`
- **hi** हिन्दी: `सक्रिय अध्याय के शीर्षक (और उपशीर्षक, यदि हो) को सीधे पांडुलिपि में बदल देता है।`
- **mr** मराठी: `सक्रिय प्रकरणाचे शीर्षक (आणि असल्यास उपशीर्षक) थेट हस्तलिखितात बदलते.`
- **ja** 日本語: `原稿内の現在の章タイトル（副題があれば副題も）を直接置き換えます。`
- **zh-Hans** 简体中文: `直接替换文稿中当前章节的标题（如有副标题也会一并更新）。`

### `ws.tip.attachEpigraph`

- **en** (source, Gemini's): Places this epigraph directly beneath the active chapter title in preview and every export format.
- **es** Español: `Coloca este epígrafe debajo del título del capítulo activo en vista previa y exportaciones.`
- **fr** Français: `Place cette épigraphe sous le titre du chapitre actif dans l’aperçu et tous les exports.`
- **de** Deutsch: `Setzt dieses Motto direkt unter den Titel des aktiven Kapitels in Vorschau und Export.`
- **it** Italiano: `Posiziona questa epigrafe sotto il titolo del capitolo attivo in anteprima e in ogni formato.`
- **pt** Português (Brazilian: needs a European rewrite): `Coloca esta epígrafe abaixo do título do capítulo ativo na prévia e em todos os formatos.`
- **nl** Nederlands: `Plaatst dit motto direct onder de titel van het actieve hoofdstuk in voorbeeld en export.`
- **pl** Polski: `Umieszcza motto tuż pod tytułem bieżącego rozdziału w podglądzie i wszystkich eksportach.`
- **ru** Русский: `Помещает эпиграф прямо под заголовком текущей главы в предпросмотре и экспортах.`
- **tr** Türkçe: `Epigrafı önizleme ve tüm dışa aktarımlarda etkin bölüm başlığının hemen altına ekler.`
- **ar** العربية: `يضع الاستهلال تحت عنوان الفصل النشط في المعاينة وجميع الصيغ.`
- **hi** हिन्दी: `पूर्वावलोकन और सभी निर्यातों में सक्रिय अध्याय के शीर्षक के ठीक नीचे पुरोवाक्य जोड़ता है।`
- **mr** मराठी: `पूर्वावलोकन आणि सर्व निर्यातांत चालू प्रकरणाच्या शीर्षकाखाली पुरोवाक्य जोडते.`
- **ja** 日本語: `プレビューと全エクスポート形式で現在の章タイトル直下に配置します。`
- **zh-Hans** 简体中文: `将此题辞放在当前章节标题下方，同步呈现在预览与全部导出中。`

### `ws.tip.copyImagePrompt`

- **en** (source, Gemini's): Copies the visual prompt to your clipboard for your illustrator or image tool.
- **es** Español: `Copia la indicación visual al portapapeles para tu ilustrador o herramienta de imagen.`
- **fr** Français: `Copie le prompt visuel dans le presse-papiers pour votre illustrateur ou outil d’image.`
- **de** Deutsch: `Kopiert den Bild-Prompt in die Zwischenablage für Illustrator oder Bildwerkzeug.`
- **it** Italiano: `Copia il prompt visivo negli appunti per il tuo illustratore o strumento di immagini.`
- **pt** Português (Brazilian: needs a European rewrite): `Copia o prompt visual para a área de transferência para seu ilustrador ou ferramenta de imagem.`
- **nl** Nederlands: `Kopieert de beeldprompt naar het klembord voor illustrator of beeldtool.`
- **pl** Polski: `Kopiuje opis wizualny do schowka dla ilustratora lub narzędzia graficznego.`
- **ru** Русский: `Копирует визуальный промпт в буфер обмена для иллюстратора или графического инструмента.`
- **tr** Türkçe: `Görsel istemi çizeriniz veya görsel aracınız için panoya kopyalar.`
- **ar** العربية: `ينسخ الوصف البصري إلى الحافظة للرسام أو أداة توليد الصور.`
- **hi** हिन्दी: `चित्रकार या इमेज टूल के लिए दृश्य प्रॉम्प्ट क्लिपबोर्ड पर कॉपी करता है।`
- **mr** मराठी: `चित्रकारासाठी किंवा इमेज टूलसाठी दृश्य प्रॉम्प्ट क्लिपबोर्डवर कॉपी करते.`
- **ja** 日本語: `イラストレーターや画像ツール向けに視覚プロンプトをクリップボードへコピーします。`
- **zh-Hans** 简体中文: `将视觉提示词复制到剪贴板，便于交给插画师或绘图工具。`

### `ws.tip.insertFrame`

- **en** (source, Gemini's): Inserts this fictional document into the active chapter as a formatted ::: insert block.
- **es** Español: `Inserta este documento ficticio en el capítulo activo como bloque ::: insert.`
- **fr** Français: `Insère ce document fictif dans le chapitre actif comme bloc ::: insert.`
- **de** Deutsch: `Fügt dieses fiktive Dokument als ::: insert-Block in das aktive Kapitel ein.`
- **it** Italiano: `Inserisce questo documento fittizio nel capitolo attivo come blocco ::: insert.`
- **pt** Português (Brazilian: needs a European rewrite): `Insere este documento fictício no capítulo ativo como bloco ::: insert.`
- **nl** Nederlands: `Voegt dit fictieve document in het actieve hoofdstuk in als ::: insert-blok.`
- **pl** Polski: `Wstawia fikcyjny dokument do bieżącego rozdziału jako blok ::: insert.`
- **ru** Русский: `Вставляет вымышленный документ в текущую главу блоком ::: insert.`
- **tr** Türkçe: `Kurgusal belgeyi etkin bölüme ::: insert kutusu olarak ekler.`
- **ar** العربية: `يدرج الوثيقة المتخيلة في الفصل النشط كصندوق ::: insert.`
- **hi** हिन्दी: `सक्रिय अध्याय में इस काल्पनिक दस्तावेज़ को ::: insert बॉक्स के रूप में डालता है।`
- **mr** मराठी: `चालू प्रकरणात हे काल्पनिक कागदपत्र ::: insert चौकटीत घालते.`
- **ja** 日本語: `架空の文書を現在の章に ::: insert ブロックとして挿入します。`
- **zh-Hans** 简体中文: `将此虚构文书作为 ::: insert 区块插入当前章节。`

### `ws.tip.insertImageBrief`

- **en** (source, Gemini's): Inserts this illustration brief and alt text into the active chapter as a ::: note cue.
- **es** Español: `Inserta esta ficha de ilustración y texto alternativo en el capítulo activo como bloque ::: note.`
- **fr** Français: `Insère ce brief d’illustration et son texte alternatif dans le chapitre actif en bloc ::: note.`
- **de** Deutsch: `Fügt dieses Illustrations-Briefing samt Alt-Text als ::: note im aktiven Kapitel ein.`
- **it** Italiano: `Inserisce questo brief visivo e il testo alt nel capitolo attivo come blocco ::: note.`
- **pt** Português (Brazilian: needs a European rewrite): `Insere este briefing de ilustração e texto alt no capítulo ativo como bloco ::: note.`
- **nl** Nederlands: `Voegt deze illustratiebriefing met alt-tekst in het actieve hoofdstuk in als ::: note.`
- **pl** Polski: `Wstawia ten brief ilustracji i tekst alt do aktywnego rozdziału jako blok ::: note.`
- **ru** Русский: `Вставляет бриф иллюстрации и альт-текст в активную главу как блок ::: note.`
- **tr** Türkçe: `Bu illüstrasyon özetini ve alt metni etkin bölüme ::: note bloğu olarak ekler.`
- **ar** العربية: `يدرج ملخص الرسم والنص البديل في الفصل النشط كملاحظة ::: note.`
- **hi** हिन्दी: `इस चित्रण ब्रीफ़ और वैकल्पिक पाठ को सक्रिय अध्याय में ::: note ब्लॉक के रूप में जोड़ता है।`
- **mr** मराठी: `हा चित्रण ब्रीफ आणि पर्यायी मजकूर सक्रिय प्रकरणात ::: note म्हणून समाविष्ट करते.`
- **ja** 日本語: `この挿絵ブリーフと代替テキストを現在の章に ::: note として挿入します。`
- **zh-Hans** 简体中文: `将此插画简报和替代文本以 ::: note 块插入当前章节。`

### `ws.tip.language`

- **en** (source, Gemini's): Choose from all 45 Beuk book languages. Non-Latin scripts automatically include transliteration for names.
- **es** Español: `Elige entre los 45 idiomas de Beuk. Las escrituras no latinas incluyen transliteración automática en los nombres.`
- **fr** Français: `Choisissez parmi les 45 langues de Beuk. Les écritures non latines incluent la translittération.`
- **de** Deutsch: `Wähle aus allen 45 Buchsprachen. Nicht-lateinische Schriften enthalten automatische Transliteration.`
- **it** Italiano: `Scegli tra le 45 lingue di Beuk. Le scritture non latine includono automaticamente la traslitterazione.`
- **pt** Português (Brazilian: needs a European rewrite): `Escolha entre os 45 idiomas do Beuk. Escritas não latinas incluem transliteração automática.`
- **nl** Nederlands: `Kies uit alle 45 boektalen van Beuk. Niet-Latijnse schriften krijgen automatisch transliteratie.`
- **pl** Polski: `Wybierz jeden z 45 języków książek Beuk. Pisma niełacińskie zawierają automatyczną transliterację.`
- **ru** Русский: `Выберите один из 45 языков Beuk. Нелатинские письменности автоматически получают транслитерацию.`
- **tr** Türkçe: `45 Beuk kitap dilinden seçin. Latin dışı alfabelerde adlar otomatik okunuşla gelir.`
- **ar** العربية: `اختر من 45 لغة كتاب في Beuk. تتضمن الأبجديات غير اللاتينية نقحرة تلقائية للأسماء.`
- **hi** हिन्दी: `Beuk की 45 पुस्तक भाषाओं में से चुनें। गैर-लैटिन लिपियों के नामों में लिप्यंतरण स्वतः शामिल होता है।`
- **mr** मराठी: `Beuk च्या ४५ पुस्तक भाषांमधून निवडा. लॅटिनबाह्य लिपींतील नावांना आपोआप लिप्यंतरण मिळते.`
- **ja** 日本語: `Beuk対応の45言語から選択。非ラテン文字では人名・地名に音訳が自動で付きます。`
- **zh-Hans** 简体中文: `从 Beuk 全部 45 种图书语言中选择。非拉丁文字名称自动包含音译。`

### `ws.tip.saveNotebook`

- **en** (source, Gemini's): Copies this writing prompt and its craft note into your book Notebook.
- **es** Español: `Copia esta consigna y su nota de oficio al Cuaderno del libro.`
- **fr** Français: `Copie cette piste d’écriture et sa note de métier dans le Carnet du livre.`
- **de** Deutsch: `Kopiert diesen Impuls samt Handwerkshinweis in dein Buch-Notizbuch.`
- **it** Italiano: `Copia questo spunto e la nota di mestiere nel Taccuino del libro.`
- **pt** Português (Brazilian: needs a European rewrite): `Copia esta proposta e sua nota de ofício para o Caderno do livro.`
- **nl** Nederlands: `Kopieert deze prompt met schrijftip naar het Notitieboek van je boek.`
- **pl** Polski: `Kopiuje tę inspirację i wskazówkę warsztatową do Notatnika książki.`
- **ru** Русский: `Копирует подсказку и заметку автора в Записную книжку книги.`
- **tr** Türkçe: `Bu istemi ve kurgu notunu kitabın Defterine kopyalar.`
- **ar** العربية: `ينسخ المقترح والملاحظة السردية إلى دفتر الكتاب.`
- **hi** हिन्दी: `इस संकेत और शिल्प टिप्पणी को पुस्तक की नोटबुक में सहेजता है।`
- **mr** मराठी: `ही कल्पना आणि लेखन टीप पुस्तकाच्या वहीत जतन करते.`
- **ja** 日本語: `このプロンプトと執筆メモを本のノートへ保存します。`
- **zh-Hans** 简体中文: `将此写作提示及要点复制到本书笔记本中。`

### `ws.titleStyle`

- **en** (source, Gemini's): Book title style
- **es** Español: `Estilo del título`
- **fr** Français: `Style de titre`
- **de** Deutsch: `Buchtitel-Stil`
- **it** Italiano: `Stile del titolo`
- **pt** Português (Brazilian: needs a European rewrite): `Estilo do título`
- **nl** Nederlands: `Titelstijl`
- **pl** Polski: `Styl tytułu`
- **ru** Русский: `Стиль названия`
- **tr** Türkçe: `Kitap adı stili`
- **ar** العربية: `أسلوب العنوان`
- **hi** हिन्दी: `शीर्षक शैली`
- **mr** मराठी: `शीर्षक शैली`
- **ja** 日本語: `タイトルのスタイル`
- **zh-Hans** 简体中文: `书名风格`

### `ws.titleStyle.gothic`

- **en** (source, Gemini's): Gothic
- **es** Español: `Gótico`
- **fr** Français: `Gothique`
- **de** Deutsch: `Schauerroman`
- **it** Italiano: `Gotico`
- **pt** Português (Brazilian: needs a European rewrite): `Gótico`
- **nl** Nederlands: `Gotisch`
- **pl** Polski: `Gotycki`
- **ru** Русский: `Готический`
- **tr** Türkçe: `Gotik`
- **ar** العربية: `قوطي`
- **hi** हिन्दी: `गॉथिक`
- **mr** मराठी: `गॉथिक`
- **ja** 日本語: `ゴシック`
- **zh-Hans** 简体中文: `哥特`

### `ws.titleStyle.historical`

- **en** (source, Gemini's): Historical
- **es** Español: `Histórico`
- **fr** Français: `Historique`
- **de** Deutsch: `Historisch`
- **it** Italiano: `Storico`
- **pt** Português (Brazilian: needs a European rewrite): `Histórico`
- **nl** Nederlands: `Historisch`
- **pl** Polski: `Historyczny`
- **ru** Русский: `Исторический`
- **tr** Türkçe: `Tarihî`
- **ar** العربية: `تاريخي`
- **hi** हिन्दी: `ऐतिहासिक`
- **mr** मराठी: `ऐतिहासिक`
- **ja** 日本語: `歴史`
- **zh-Hans** 简体中文: `历史`

### `ws.titleStyle.literary`

- **en** (source, Gemini's): Literary
- **es** Español: `Literario`
- **fr** Français: `Littéraire`
- **de** Deutsch: `Literarisch`
- **it** Italiano: `Letterario`
- **pt** Português (Brazilian: needs a European rewrite): `Literário`
- **nl** Nederlands: `Literair`
- **pl** Polski: `Literacki`
- **ru** Русский: `Литературный`
- **tr** Türkçe: `Edebî`
- **ar** العربية: `أدبي`
- **hi** हिन्दी: `साहित्यिक`
- **mr** मराठी: `साहित्यिक`
- **ja** 日本語: `文芸`
- **zh-Hans** 简体中文: `文学`

### `ws.titleStyle.minimal`

- **en** (source, Gemini's): Minimal
- **es** Español: `Minimalista`
- **fr** Français: `Minimal`
- **de** Deutsch: `Minimalistisch`
- **it** Italiano: `Minimale`
- **pt** Português (Brazilian: needs a European rewrite): `Minimalista`
- **nl** Nederlands: `Minimalistisch`
- **pl** Polski: `Minimalistyczny`
- **ru** Русский: `Минимализм`
- **tr** Türkçe: `Minimalist`
- **ar** العربية: `بسيط`
- **hi** हिन्दी: `न्यूनतम`
- **mr** मराठी: `किमान`
- **ja** 日本語: `ミニマル`
- **zh-Hans** 简体中文: `极简`

### `ws.titleStyle.mystery`

- **en** (source, Gemini's): Mystery / Thriller
- **es** Español: `Misterio / Suspense`
- **fr** Français: `Mystère / Thriller`
- **de** Deutsch: `Krimi / Thriller`
- **it** Italiano: `Giallo / Thriller`
- **pt** Português (Brazilian: needs a European rewrite): `Mistério / Suspense`
- **nl** Nederlands: `Mysterie / Thriller`
- **pl** Polski: `Kryminał / Thriller`
- **ru** Русский: `Детектив / Триллер`
- **tr** Türkçe: `Gizem / Gerilim`
- **ar** العربية: `غموض وإثارة`
- **hi** हिन्दी: `रहस्य / थ्रिलर`
- **mr** मराठी: `गूढ / थ्रिलर`
- **ja** 日本語: `ミステリー／サスペンス`
- **zh-Hans** 简体中文: `悬疑 / 惊悚`

### `ws.titleStyle.series`

- **en** (source, Gemini's): Series / Trilogy
- **es** Español: `Serie / Trilogía`
- **fr** Français: `Série / Trilogie`
- **de** Deutsch: `Reihe / Trilogie`
- **it** Italiano: `Serie / Trilogia`
- **pt** Português (Brazilian: needs a European rewrite): `Série / Trilogia`
- **nl** Nederlands: `Serie / Trilogie`
- **pl** Polski: `Seria / Trylogia`
- **ru** Русский: `Серия / Трилогия`
- **tr** Türkçe: `Seri / Üçleme`
- **ar** العربية: `سلسلة / ثلاثية`
- **hi** हिन्दी: `श्रृंखला / त्रयी`
- **mr** मराठी: `मालिका / त्रयी`
- **ja** 日本語: `シリーズ／三部作`
- **zh-Hans** 简体中文: `系列 / 三部曲`

### `ws.copyRefused`

- **en** (source, Claude's): Your browser didn't let Beuk copy to the clipboard.
- **es** Español: `Tu navegador no dejó que Beuk copiara al portapapeles.`
- **fr** Français: `Votre navigateur n’a pas laissé Beuk copier dans le presse-papiers.`
- **de** Deutsch: `Ihr Browser hat Beuk nicht in die Zwischenablage kopieren lassen.`
- **it** Italiano: `Il browser non ha permesso a Beuk di copiare negli appunti.`
- **pt** Português: `O seu navegador não deixou o Beuk copiar para a área de transferência.`
- **nl** Nederlands: `Uw browser liet Beuk niet naar het klembord kopiëren.`
- **pl** Polski: `Przeglądarka nie pozwoliła Beuk skopiować do schowka.`
- **ru** Русский: `Браузер не разрешил Beuk скопировать в буфер обмена.`
- **tr** Türkçe: `Tarayıcınız Beuk'un panoya kopyalamasına izin vermedi.`
- **ar** العربية: `لم يسمح متصفحك لـ Beuk بالنسخ إلى الحافظة.`
- **hi** हिन्दी: `आपके ब्राउज़र ने Beuk को क्लिपबोर्ड पर कॉपी नहीं करने दिया।`
- **mr** मराठी: `तुमच्या ब्राउझरने Beuk ला क्लिपबोर्डवर कॉपी करू दिले नाही.`
- **ja** 日本語: `ブラウザが Beuk にクリップボードへのコピーを許可しませんでした。`
- **zh-Hans** 简体中文: `你的浏览器不允许 Beuk 复制到剪贴板。`

### `ws.forgetShown`

- **en** (source, Claude's): Allow them again
- **es** Español: `Permitirlos de nuevo`
- **fr** Français: `Les autoriser de nouveau`
- **de** Deutsch: `Wieder zulassen`
- **it** Italiano: `Consentili di nuovo`
- **pt** Português: `Permitir de novo`
- **nl** Nederlands: `Weer toestaan`
- **pl** Polski: `Dopuść je ponownie`
- **ru** Русский: `Разрешить снова`
- **tr** Türkçe: `Yeniden izin ver`
- **ar** العربية: `السماح بها مجددًا`
- **hi** हिन्दी: `इन्हें फिर से आने दें`
- **mr** मराठी: `ती पुन्हा येऊ द्या`
- **ja** 日本語: `もう一度許可する`
- **zh-Hans** 简体中文: `允许再次出现`

### `ws.group.manuscript`

- **en** (source, Claude's): Manuscript
- **es** Español: `Manuscrito`
- **fr** Français: `Manuscrit`
- **de** Deutsch: `Manuskript`
- **it** Italiano: `Manoscritto`
- **pt** Português: `Manuscrito`
- **nl** Nederlands: `Manuscript`
- **pl** Polski: `Rękopis`
- **ru** Русский: `Рукопись`
- **tr** Türkçe: `Müsvedde`
- **ar** العربية: `المخطوطة`
- **hi** हिन्दी: `पांडुलिपि`
- **mr** मराठी: `हस्तलिखित`
- **ja** 日本語: `原稿`
- **zh-Hans** 简体中文: `书稿`

### `ws.group.naming`

- **en** (source, Claude's): Names & Titles
- **es** Español: `Nombres y títulos`
- **fr** Français: `Noms et titres`
- **de** Deutsch: `Namen und Titel`
- **it** Italiano: `Nomi e titoli`
- **pt** Português: `Nomes e títulos`
- **nl** Nederlands: `Namen en titels`
- **pl** Polski: `Imiona i tytuły`
- **ru** Русский: `Имена и названия`
- **tr** Türkçe: `Adlar ve başlıklar`
- **ar** العربية: `الأسماء والعناوين`
- **hi** हिन्दी: `नाम और शीर्षक`
- **mr** मराठी: `नावे आणि शीर्षके`
- **ja** 日本語: `名前とタイトル`
- **zh-Hans** 简体中文: `名字与标题`

### `ws.group.prompts`

- **en** (source, Claude's): Prompts
- **es** Español: `Propuestas`
- **fr** Français: `Pistes`
- **de** Deutsch: `Impulse`
- **it** Italiano: `Spunti`
- **pt** Português: `Sugestões`
- **nl** Nederlands: `Aanzetten`
- **pl** Polski: `Podpowiedzi`
- **ru** Русский: `Подсказки`
- **tr** Türkçe: `Esin kaynakları`
- **ar** العربية: `أفكار للكتابة`
- **hi** हिन्दी: `लेखन संकेत`
- **mr** मराठी: `लेखन सूचना`
- **ja** 日本語: `書くきっかけ`
- **zh-Hans** 简体中文: `写作提示`

### `ws.inserted`

- **en** (source, Claude's): Inserted
- **es** Español: `Insertado`
- **fr** Français: `Inséré`
- **de** Deutsch: `Eingefügt`
- **it** Italiano: `Inserito`
- **pt** Português: `Inserido`
- **nl** Nederlands: `Ingevoegd`
- **pl** Polski: `Wstawiono`
- **ru** Русский: `Вставлено`
- **tr** Türkçe: `Eklendi`
- **ar** العربية: `أُدرج`
- **hi** हिन्दी: `जोड़ दिया गया`
- **mr** मराठी: `घातले`
- **ja** 日本語: `挿入しました`
- **zh-Hans** 简体中文: `已插入`

### `ws.noRepeats`

- **en** (source, Claude's): No repeats: names and titles already shown for this book are left out.
- **es** Español: `Sin repeticiones: los nombres y títulos ya mostrados para este libro se dejan fuera.`
- **fr** Français: `Sans répétition : les noms et titres déjà proposés pour ce livre sont écartés.`
- **de** Deutsch: `Keine Wiederholungen: Namen und Titel, die für dieses Buch schon gezeigt wurden, bleiben weg.`
- **it** Italiano: `Niente ripetizioni: i nomi e i titoli già mostrati per questo libro restano fuori.`
- **pt** Português: `Sem repetições: os nomes e títulos já mostrados para este livro ficam de fora.`
- **nl** Nederlands: `Geen herhalingen: namen en titels die voor dit boek al getoond zijn, blijven weg.`
- **pl** Polski: `Bez powtórzeń: imiona i tytuły już pokazane dla tej książki są pomijane.`
- **ru** Русский: `Без повторов: имена и названия, уже показанные для этой книги, не предлагаются.`
- **tr** Türkçe: `Tekrar yok: bu kitap için daha önce gösterilen adlar ve başlıklar dışarıda bırakılır.`
- **ar** العربية: `بلا تكرار: الأسماء والعناوين التي عُرضت لهذا الكتاب تُستبعد.`
- **hi** हिन्दी: `कोई दोहराव नहीं: इस किताब के लिए पहले दिखाए गए नाम और शीर्षक छोड़ दिए जाते हैं।`
- **mr** मराठी: `पुनरावृत्ती नाही: या पुस्तकासाठी आधी दाखवलेली नावे आणि शीर्षके वगळली जातात.`
- **ja** 日本語: `重複なし：この本ですでに表示した名前とタイトルは除きます。`
- **zh-Hans** 简体中文: `不重复：已为这本书显示过的名字和标题不会再出现。`

### `ws.note.brief`

- **en** (source, Claude's): Illustration brief: {title}
- **es** Español: `Encargo de ilustración: {title}`
- **fr** Français: `Commande d’illustration : {title}`
- **de** Deutsch: `Illustrationsauftrag: {title}`
- **it** Italiano: `Brief per l’illustrazione: {title}`
- **pt** Português: `Pedido de ilustração: {title}`
- **nl** Nederlands: `Illustratieopdracht: {title}`
- **pl** Polski: `Zlecenie ilustracji: {title}`
- **ru** Русский: `Задание на иллюстрацию: {title}`
- **tr** Türkçe: `Resim siparişi: {title}`
- **ar** العربية: `طلب رسم توضيحي: {title}`
- **hi** हिन्दी: `चित्र का ब्योरा: {title}`
- **mr** मराठी: `चित्राचा तपशील: {title}`
- **ja** 日本語: `挿絵の依頼メモ: {title}`
- **zh-Hans** 简体中文: `插图需求：{title}`

### `ws.note.titleIdea`

- **en** (source, Claude's): Book title idea: {title}
- **es** Español: `Idea de título: {title}`
- **fr** Français: `Idée de titre : {title}`
- **de** Deutsch: `Titelidee: {title}`
- **it** Italiano: `Idea per il titolo: {title}`
- **pt** Português: `Ideia de título: {title}`
- **nl** Nederlands: `Titelidee: {title}`
- **pl** Polski: `Pomysł na tytuł: {title}`
- **ru** Русский: `Идея названия: {title}`
- **tr** Türkçe: `Kitap adı fikri: {title}`
- **ar** العربية: `فكرة عنوان: {title}`
- **hi** हिन्दी: `शीर्षक का विचार: {title}`
- **mr** मराठी: `शीर्षकाची कल्पना: {title}`
- **ja** 日本語: `タイトル案: {title}`
- **zh-Hans** 简体中文: `书名构想：{title}`

### `ws.options`

- **en** (source, Claude's): Options
- **es** Español: `Opciones`
- **fr** Français: `Options`
- **de** Deutsch: `Optionen`
- **it** Italiano: `Opzioni`
- **pt** Português: `Opções`
- **nl** Nederlands: `Opties`
- **pl** Polski: `Opcje`
- **ru** Русский: `Параметры`
- **tr** Türkçe: `Seçenekler`
- **ar** العربية: `خيارات`
- **hi** हिन्दी: `विकल्प`
- **mr** मराठी: `पर्याय`
- **ja** 日本語: `オプション`
- **zh-Hans** 简体中文: `选项`

### `ws.presets`

- **en** (source, Claude's): Story presets
- **es** Español: `Historias de ejemplo`
- **fr** Français: `Histoires types`
- **de** Deutsch: `Beispielgeschichten`
- **it** Italiano: `Storie di esempio`
- **pt** Português: `Histórias de exemplo`
- **nl** Nederlands: `Voorbeeldverhalen`
- **pl** Polski: `Przykładowe historie`
- **ru** Русский: `Примеры историй`
- **tr** Türkçe: `Örnek hikâyeler`
- **ar** العربية: `قصص نموذجية`
- **hi** हिन्दी: `नमूना कहानियाँ`
- **mr** मराठी: `नमुना कथा`
- **ja** 日本語: `物語のサンプル`
- **zh-Hans** 简体中文: `故事示例`

### `ws.presetsTip`

- **en** (source, Claude's): Sample story setups that fill Genre, Era and Premise
- **es** Español: `Planteamientos de ejemplo que rellenan Género literario, Época y Premisa`
- **fr** Français: `Des exemples d’histoire qui remplissent Genre littéraire, Époque et Prémisse`
- **de** Deutsch: `Beispiel-Ausgangslagen, die Genre, Epoche und Prämisse ausfüllen`
- **it** Italiano: `Spunti di storia che compilano Genere, Epoca e Premessa`
- **pt** Português: `Exemplos de história que preenchem Gênero, Época e Premissa`
- **nl** Nederlands: `Voorbeelden van verhalen die Genre, Tijdperk en Premisse invullen`
- **pl** Polski: `Przykładowe zarysy historii, które wypełniają Gatunek, Epokę i Założenie`
- **ru** Русский: `Примеры историй, которые заполняют Жанр, Эпоху и Завязку`
- **tr** Türkçe: `Tür, Dönem ve Önerme alanlarını dolduran örnek hikâye kurguları`
- **ar** العربية: `منطلقات قصصية نموذجية تملأ النوع الأدبي والحقبة والفكرة`
- **hi** हिन्दी: `नमूना कहानी-ढाँचे जो विधा, काल और आधार भर देते हैं`
- **mr** मराठी: `नमुना कथा-मांडणी जी साहित्यप्रकार, काळ आणि मूळ कल्पना भरते`
- **ja** 日本語: `ジャンル・時代・前提を埋める物語の設定例`
- **zh-Hans** 简体中文: `填好题材、时代和前提的故事设定示例`

### `ws.shownNoRepeats`

- **en** (source, Claude's): {n} shown so far; none of them comes again.
- **es** Español: `{n} mostrados hasta ahora; ninguno volverá a salir.`
- **fr** Français: `{n} proposés jusqu’ici ; aucun ne reviendra.`
- **de** Deutsch: `Bisher {n} gezeigt; keiner davon kommt wieder.`
- **it** Italiano: `{n} mostrati finora; nessuno tornerà.`
- **pt** Português: `{n} mostrados até agora; nenhum volta a aparecer.`
- **nl** Nederlands: `Tot nu toe {n} getoond; geen ervan komt terug.`
- **pl** Polski: `Pokazane dotąd: {n}; żadne się nie powtórzy.`
- **ru** Русский: `Показано: {n}; ни одно не повторится.`
- **tr** Türkçe: `Şimdiye kadar {n} gösterildi; hiçbiri yeniden gelmez.`
- **ar** العربية: `عُرض حتى الآن: {n}؛ لن يعود أيٌّ منها.`
- **hi** हिन्दी: `अब तक {n} दिखाए गए; इनमें से कोई दोबारा नहीं आएगा।`
- **mr** मराठी: `आतापर्यंत {n} दाखवली; यातले कोणतेही पुन्हा येणार नाही.`
- **ja** 日本語: `これまでに {n} 件表示。どれも二度と出ません。`
- **zh-Hans** 简体中文: `已显示 {n} 个；都不会再出现。`

### `ws.tip.seedSame`

- **en** (source, Claude's): The same seed and settings give the same list on any device. After each batch, Generate moves on to the next seed.
- **es** Español: `La misma semilla y los mismos ajustes dan la misma lista en cualquier dispositivo. Tras cada tanda, Generar pasa a la semilla siguiente.`
- **fr** Français: `La même graine et les mêmes réglages donnent la même liste sur tout appareil. Après chaque série, Générer passe à la graine suivante.`
- **de** Deutsch: `Derselbe Seed und dieselben Einstellungen ergeben auf jedem Gerät dieselbe Liste. Nach jeder Runde geht Erzeugen zum nächsten Seed.`
- **it** Italiano: `Lo stesso seme e le stesse impostazioni danno lo stesso elenco su qualsiasi dispositivo. Dopo ogni serie, Genera passa al seme successivo.`
- **pt** Português: `A mesma semente e as mesmas definições dão a mesma lista em qualquer dispositivo. Depois de cada série, Gerar passa à semente seguinte.`
- **nl** Nederlands: `Dezelfde seed en instellingen geven op elk apparaat dezelfde lijst. Na elke reeks gaat Genereren naar de volgende seed.`
- **pl** Polski: `To samo ziarno i te same ustawienia dają tę samą listę na każdym urządzeniu. Po każdej serii Generuj przechodzi do następnego ziarna.`
- **ru** Русский: `Одно и то же зерно и те же настройки дают один и тот же список на любом устройстве. После каждой серии «Сгенерировать» переходит к следующему зерну.`
- **tr** Türkçe: `Aynı tohum ve aynı ayarlar her cihazda aynı listeyi verir. Her seriden sonra Üret bir sonraki tohuma geçer.`
- **ar** العربية: `البذرة نفسها والإعدادات نفسها تعطي القائمة نفسها على أي جهاز. بعد كل دفعة ينتقل زر التوليد إلى البذرة التالية.`
- **hi** हिन्दी: `एक ही बीज और एक ही सेटिंग से हर डिवाइस पर एक ही सूची बनती है। हर खेप के बाद बनाएँ अगले बीज पर चला जाता है।`
- **mr** मराठी: `तेच बीज आणि त्याच सेटिंग्जमुळे कोणत्याही डिव्हाइसवर तीच यादी मिळते. प्रत्येक संचानंतर तयार करा पुढच्या बीजावर जाते.`
- **ja** 日本語: `同じシードと設定なら、どの端末でも同じ一覧になります。生成するたびに、次のシードへ進みます。`
- **zh-Hans** 简体中文: `相同的种子和设置在任何设备上都会给出相同的列表。每生成一批后，“生成”会换到下一个种子。`

### `ws.rename.open`

- **en** (source, Claude's): Rename a character to this…
- **es** Español: `Dar este nombre a un personaje…`
- **fr** Français: `Donner ce nom à un personnage…`
- **de** Deutsch: `Einer Figur diesen Namen geben …`
- **it** Italiano: `Dai questo nome a un personaggio…`
- **pt** Português: `Dar este nome a uma personagem…`
- **nl** Nederlands: `Een personage deze naam geven…`
- **pl** Polski: `Nadaj to imię postaci…`
- **ru** Русский: `Дать персонажу это имя…`
- **tr** Türkçe: `Bir karaktere bu adı ver…`
- **ar** العربية: `إعطاء هذا الاسم لشخصية…`
- **hi** हिन्दी: `किसी पात्र को यह नाम दें…`
- **mr** मराठी: `एखाद्या पात्राला हे नाव द्या…`
- **ja** 日本語: `この名前を登場人物に付ける…`
- **zh-Hans** 简体中文: `把这个名字给一个角色…`
### `ws.rename.title`

- **en** (source, Claude's): Rename in the manuscript
- **es** Español: `Renombrar en el manuscrito`
- **fr** Français: `Renommer dans le manuscrit`
- **de** Deutsch: `Im Manuskript umbenennen`
- **it** Italiano: `Rinomina nel manoscritto`
- **pt** Português: `Mudar o nome no manuscrito`
- **nl** Nederlands: `Hernoemen in het manuscript`
- **pl** Polski: `Zmień imię w rękopisie`
- **ru** Русский: `Переименовать в рукописи`
- **tr** Türkçe: `Müsveddede yeniden adlandır`
- **ar** العربية: `إعادة التسمية في المخطوطة`
- **hi** हिन्दी: `पांडुलिपि में नाम बदलें`
- **mr** मराठी: `हस्तलिखितात नाव बदला`
- **ja** 日本語: `原稿の中で名前を変える`
- **zh-Hans** 简体中文: `在书稿中改名`
### `ws.rename.intro`

- **en** (source, Claude's): Beuk lists every place where the character's name, or a name it is also called in the Covenant, stands as a whole word: in chapter titles, subtitles and text. Untick any place you want to keep. Nothing changes until you press Rename, and Undo puts it back.
- **es** Español: `Beuk muestra cada lugar donde el nombre del personaje, o un nombre con el que también se le llama en el Pacto, aparece como palabra completa: en títulos y subtítulos de capítulo y en el texto. Desmarca los lugares que quieras conservar. Nada cambia hasta que pulses Renombrar, y Deshacer lo devuelve.`
- **fr** Français: `Beuk liste chaque endroit où le nom du personnage, ou un nom sous lequel il est aussi appelé dans le Pacte, figure en mot entier : dans les titres et sous-titres de chapitre et dans le texte. Décochez les endroits à garder. Rien ne change avant que vous appuyiez sur Renommer, et Annuler rétablit tout.`
- **de** Deutsch: `Beuk listet jede Stelle, an der der Name der Figur oder ein Name, unter dem sie im Pakt auch genannt wird, als ganzes Wort steht: in Kapiteltiteln, Untertiteln und im Text. Entfernen Sie das Häkchen bei Stellen, die bleiben sollen. Nichts ändert sich, bevor Sie auf Umbenennen drücken, und Rückgängig stellt alles wieder her.`
- **it** Italiano: `Beuk elenca ogni punto in cui il nome del personaggio, o un nome con cui è chiamato anche nel Patto, compare come parola intera: nei titoli e sottotitoli dei capitoli e nel testo. Togli la spunta ai punti che vuoi tenere. Non cambia nulla finché non premi Rinomina, e Annulla rimette tutto com’era.`
- **pt** Português: `O Beuk lista cada sítio onde o nome da personagem, ou um nome pelo qual também é chamada no Pacto, aparece como palavra inteira: nos títulos e subtítulos dos capítulos e no texto. Desmarque os sítios que quer manter. Nada muda até carregar em Mudar o nome, e Anular repõe tudo.`
- **nl** Nederlands: `Beuk toont elke plek waar de naam van het personage, of een naam waaronder het in het Verbond ook bekendstaat, als heel woord voorkomt: in hoofdstuktitels, ondertitels en de tekst. Vink plekken uit die u wilt houden. Er verandert niets tot u op Hernoemen drukt, en Ongedaan maken zet het terug.`
- **pl** Polski: `Beuk pokazuje każde miejsce, w którym imię postaci albo imię, pod którym występuje ona także w Przymierzu, stoi jako całe słowo: w tytułach i podtytułach rozdziałów oraz w tekście. Odznacz miejsca, które chcesz zostawić. Nic się nie zmieni, dopóki nie naciśniesz Zmień imię, a Cofnij przywraca wszystko.`
- **ru** Русский: `Beuk показывает каждое место, где имя персонажа или имя, под которым он также известен в Завете, стоит отдельным словом: в названиях и подзаголовках глав и в тексте. Снимите отметку с мест, которые нужно оставить. Ничего не изменится, пока вы не нажмёте «Переименовать», а «Отменить» всё вернёт.`
- **tr** Türkçe: `Beuk, karakterin adının ya da Ahit'te bilinen diğer bir adının tam sözcük olarak geçtiği her yeri listeler: bölüm başlıklarında, alt başlıklarda ve metinde. Korumak istediğiniz yerlerin işaretini kaldırın. Yeniden adlandır'a basana kadar hiçbir şey değişmez ve Geri al her şeyi eski haline getirir.`
- **ar** العربية: `يعرض Beuk كل موضع يرد فيه اسم الشخصية، أو اسم آخر تُعرف به في الميثاق، كلمةً كاملة: في عناوين الفصول وعناوينها الفرعية وفي النص. ألغِ تحديد المواضع التي تريد إبقاءها. لا يتغير شيء حتى تضغط إعادة التسمية، والتراجع يعيد كل شيء.`
- **hi** हिन्दी: `Beuk हर वह जगह दिखाता है जहाँ पात्र का नाम, या अनुबंध में उसका कोई और नाम, पूरे शब्द के रूप में आता है: अध्यायों के शीर्षक, उपशीर्षक और पाठ में। जो जगहें आप वैसी ही रखना चाहें, उनका निशान हटा दें। नाम बदलें दबाने तक कुछ नहीं बदलता, और पहले जैसा करें सब वापस ले आता है।`
- **mr** मराठी: `पात्राचे नाव, किंवा करारात त्याला ज्या दुसऱ्या नावाने ओळखले जाते ते नाव, पूर्ण शब्द म्हणून जिथे जिथे येते ती प्रत्येक जागा Beuk दाखवते: प्रकरणांची शीर्षके, उपशीर्षके आणि मजकूर यांत. जी जागा तशीच ठेवायची आहे तिची खूण काढा. नाव बदला दाबेपर्यंत काहीही बदलत नाही, आणि पूर्ववत करा सर्व परत आणते.`
- **ja** 日本語: `登場人物の名前、または盟約で別名として登録された名前が、ひとつの語として現れる場所を、章のタイトル・サブタイトル・本文からすべて一覧にします。そのままにしたい場所はチェックを外してください。「名前を変える」を押すまで何も変わらず、「元に戻す」で元どおりになります。`
- **zh-Hans** 简体中文: `Beuk 列出角色的名字，或它在盟约中的其他称呼，作为完整词语出现的每一处：章节标题、副标题和正文。取消勾选你想保留的地方。在你按下“改名”之前什么都不会改变，“撤销”可以全部恢复。`
### `ws.rename.character`

- **en** (source, Claude's): Character
- **es** Español: `Personaje`
- **fr** Français: `Personnage`
- **de** Deutsch: `Figur`
- **it** Italiano: `Personaggio`
- **pt** Português: `Personagem`
- **nl** Nederlands: `Personage`
- **pl** Polski: `Postać`
- **ru** Русский: `Персонаж`
- **tr** Türkçe: `Karakter`
- **ar** العربية: `الشخصية`
- **hi** हिन्दी: `पात्र`
- **mr** मराठी: `पात्र`
- **ja** 日本語: `登場人物`
- **zh-Hans** 简体中文: `角色`
### `ws.rename.to`

- **en** (source, Claude's): New name: {name}
- **es** Español: `Nombre nuevo: {name}`
- **fr** Français: `Nouveau nom : {name}`
- **de** Deutsch: `Neuer Name: {name}`
- **it** Italiano: `Nuovo nome: {name}`
- **pt** Português: `Nome novo: {name}`
- **nl** Nederlands: `Nieuwe naam: {name}`
- **pl** Polski: `Nowe imię: {name}`
- **ru** Русский: `Новое имя: {name}`
- **tr** Türkçe: `Yeni ad: {name}`
- **ar** العربية: `الاسم الجديد: {name}`
- **hi** हिन्दी: `नया नाम: {name}`
- **mr** मराठी: `नवे नाव: {name}`
- **ja** 日本語: `新しい名前: {name}`
- **zh-Hans** 简体中文: `新名字：{name}`
### `ws.rename.terms`

- **en** (source, Claude's): Looking for: {list}
- **es** Español: `Se busca: {list}`
- **fr** Français: `Recherché : {list}`
- **de** Deutsch: `Gesucht wird: {list}`
- **it** Italiano: `Si cerca: {list}`
- **pt** Português: `A procurar: {list}`
- **nl** Nederlands: `Gezocht wordt: {list}`
- **pl** Polski: `Szukane: {list}`
- **ru** Русский: `Ищем: {list}`
- **tr** Türkçe: `Aranan: {list}`
- **ar** العربية: `يُبحث عن: {list}`
- **hi** हिन्दी: `खोजे जा रहे नाम: {list}`
- **mr** मराठी: `शोधत आहोत: {list}`
- **ja** 日本語: `探す名前: {list}`
- **zh-Hans** 简体中文: `查找：{list}`
### `ws.rename.cases`

- **en** (source, Claude's): Found as: {list}
- **es** Español: `Encontrado como: {list}`
- **fr** Français: `Trouvé sous la forme : {list}`
- **de** Deutsch: `Gefunden als: {list}`
- **it** Italiano: `Trovato come: {list}`
- **pt** Português: `Encontrado como: {list}`
- **nl** Nederlands: `Gevonden als: {list}`
- **pl** Polski: `Znalezione jako: {list}`
- **ru** Русский: `Найдено в виде: {list}`
- **tr** Türkçe: `Bulunan biçimler: {list}`
- **ar** العربية: `وُجد بهذه الصيغ: {list}`
- **hi** हिन्दी: `इन रूपों में मिला: {list}`
- **mr** मराठी: `या रूपांत सापडले: {list}`
- **ja** 日本語: `見つかった形: {list}`
- **zh-Hans** 简体中文: `找到的形式：{list}`
### `ws.rename.none`

- **en** (source, Claude's): None of these names stands as a whole word anywhere in the book.
- **es** Español: `Ninguno de estos nombres aparece como palabra completa en el libro.`
- **fr** Français: `Aucun de ces noms ne figure en mot entier dans le livre.`
- **de** Deutsch: `Keiner dieser Namen steht irgendwo im Buch als ganzes Wort.`
- **it** Italiano: `Nessuno di questi nomi compare come parola intera nel libro.`
- **pt** Português: `Nenhum destes nomes aparece como palavra inteira em parte alguma do livro.`
- **nl** Nederlands: `Geen van deze namen staat ergens in het boek als heel woord.`
- **pl** Polski: `Żadne z tych imion nie występuje w książce jako całe słowo.`
- **ru** Русский: `Ни одно из этих имён не встречается в книге отдельным словом.`
- **tr** Türkçe: `Bu adların hiçbiri kitapta tam sözcük olarak geçmiyor.`
- **ar** العربية: `لا يرد أيٌّ من هذه الأسماء كلمةً كاملة في أي موضع من الكتاب.`
- **hi** हिन्दी: `इनमें से कोई भी नाम किताब में कहीं भी पूरे शब्द के रूप में नहीं है।`
- **mr** मराठी: `यांपैकी कोणतेही नाव पुस्तकात कुठेही पूर्ण शब्द म्हणून नाही.`
- **ja** 日本語: `これらの名前は、本のどこにもひとつの語としては現れません。`
- **zh-Hans** 简体中文: `这些名字都没有作为完整词语出现在书中任何地方。`
### `ws.rename.notArrived`

- **en** (source, Claude's): Part of the book hasn't arrived in this tab yet, so it can't all be searched. Nothing was renamed. Try again in a moment.
- **es** Español: `Parte del libro aún no ha llegado a esta pestaña, así que no se puede buscar en todo. No se ha renombrado nada. Inténtalo de nuevo en un momento.`
- **fr** Français: `Une partie du livre n’est pas encore arrivée dans cet onglet ; on ne peut donc pas tout chercher. Rien n’a été renommé. Réessayez dans un instant.`
- **de** Deutsch: `Ein Teil des Buchs ist in diesem Tab noch nicht angekommen, daher kann nicht alles durchsucht werden. Es wurde nichts umbenannt. Versuchen Sie es gleich noch einmal.`
- **it** Italiano: `Una parte del libro non è ancora arrivata in questa scheda, quindi non si può cercare in tutto. Non è stato rinominato nulla. Riprova tra un momento.`
- **pt** Português: `Parte do livro ainda não chegou a este separador, por isso não se pode procurar em tudo. Nada foi alterado. Tente de novo daqui a pouco.`
- **nl** Nederlands: `Een deel van het boek is nog niet in dit tabblad aangekomen, dus niet alles kan doorzocht worden. Er is niets hernoemd. Probeer het zo meteen opnieuw.`
- **pl** Polski: `Część książki nie dotarła jeszcze do tej karty, więc nie da się przeszukać całości. Nic nie zostało zmienione. Spróbuj ponownie za chwilę.`
- **ru** Русский: `Часть книги ещё не пришла в эту вкладку, поэтому искать во всей книге нельзя. Ничего не переименовано. Попробуйте ещё раз через минуту.`
- **tr** Türkçe: `Kitabın bir kısmı bu sekmeye henüz gelmedi, bu yüzden tamamı aranamıyor. Hiçbir şey yeniden adlandırılmadı. Birazdan yeniden deneyin.`
- **ar** العربية: `جزء من الكتاب لم يصل إلى هذا التبويب بعد، لذا لا يمكن البحث فيه كله. لم تُغيَّر أي تسمية. حاول مجددًا بعد قليل.`
- **hi** हिन्दी: `किताब का कुछ हिस्सा अभी इस टैब में नहीं पहुँचा है, इसलिए पूरी खोज नहीं हो सकती। कोई नाम नहीं बदला गया। थोड़ी देर में फिर कोशिश करें।`
- **mr** मराठी: `पुस्तकाचा काही भाग अजून या टॅबमध्ये आलेला नाही, म्हणून सगळीकडे शोधता येत नाही. कोणतेही नाव बदलले नाही. थोड्या वेळाने पुन्हा प्रयत्न करा.`
- **ja** 日本語: `本の一部がまだこのタブに届いていないため、すべては探せません。名前は変えていません。少し待ってからもう一度お試しください。`
- **zh-Hans** 简体中文: `书的一部分还没有到达这个标签页，所以无法全部查找。没有改动任何名字。请稍后再试。`
### `ws.rename.inTitle`

- **en** (source, Claude's): {section} · title
- **es** Español: `{section} · título`
- **fr** Français: `{section} · titre`
- **de** Deutsch: `{section} · Titel`
- **it** Italiano: `{section} · titolo`
- **pt** Português: `{section} · título`
- **nl** Nederlands: `{section} · titel`
- **pl** Polski: `{section} · tytuł`
- **ru** Русский: `{section} · название`
- **tr** Türkçe: `{section} · başlık`
- **ar** العربية: `{section} · العنوان`
- **hi** हिन्दी: `{section} · शीर्षक`
- **mr** मराठी: `{section} · शीर्षक`
- **ja** 日本語: `{section} · タイトル`
- **zh-Hans** 简体中文: `{section} · 标题`
### `ws.rename.inSubtitle`

- **en** (source, Claude's): {section} · subtitle
- **es** Español: `{section} · subtítulo`
- **fr** Français: `{section} · sous-titre`
- **de** Deutsch: `{section} · Untertitel`
- **it** Italiano: `{section} · sottotitolo`
- **pt** Português: `{section} · subtítulo`
- **nl** Nederlands: `{section} · ondertitel`
- **pl** Polski: `{section} · podtytuł`
- **ru** Русский: `{section} · подзаголовок`
- **tr** Türkçe: `{section} · alt başlık`
- **ar** العربية: `{section} · العنوان الفرعي`
- **hi** हिन्दी: `{section} · उपशीर्षक`
- **mr** मराठी: `{section} · उपशीर्षक`
- **ja** 日本語: `{section} · サブタイトル`
- **zh-Hans** 简体中文: `{section} · 副标题`
### `ws.rename.all`

- **en** (source, Claude's): Tick all
- **es** Español: `Marcar todo`
- **fr** Français: `Tout cocher`
- **de** Deutsch: `Alle anhaken`
- **it** Italiano: `Spunta tutto`
- **pt** Português: `Marcar tudo`
- **nl** Nederlands: `Alles aanvinken`
- **pl** Polski: `Zaznacz wszystko`
- **ru** Русский: `Отметить все`
- **tr** Türkçe: `Tümünü işaretle`
- **ar** العربية: `تحديد الكل`
- **hi** हिन्दी: `सभी पर निशान लगाएँ`
- **mr** मराठी: `सर्वांवर खूण करा`
- **ja** 日本語: `すべてチェック`
- **zh-Hans** 简体中文: `全部勾选`
### `ws.rename.noneSel`

- **en** (source, Claude's): Untick all
- **es** Español: `Desmarcar todo`
- **fr** Français: `Tout décocher`
- **de** Deutsch: `Alle Häkchen entfernen`
- **it** Italiano: `Togli tutte le spunte`
- **pt** Português: `Desmarcar tudo`
- **nl** Nederlands: `Alles uitvinken`
- **pl** Polski: `Odznacz wszystko`
- **ru** Русский: `Снять все отметки`
- **tr** Türkçe: `Tüm işaretleri kaldır`
- **ar** العربية: `إلغاء تحديد الكل`
- **hi** हिन्दी: `सभी निशान हटाएँ`
- **mr** मराठी: `सर्व खुणा काढा`
- **ja** 日本語: `すべてのチェックを外す`
- **zh-Hans** 简体中文: `全部取消勾选`
### `ws.rename.entry`

- **en** (source, Claude's): Also change the character's name in the Covenant to {name}
- **es** Español: `Cambiar también el nombre del personaje en el Pacto a {name}`
- **fr** Français: `Changer aussi le nom du personnage dans le Pacte en {name}`
- **de** Deutsch: `Den Namen der Figur im Pakt ebenfalls in {name} ändern`
- **it** Italiano: `Cambia anche il nome del personaggio nel Patto in {name}`
- **pt** Português: `Mudar também o nome da personagem no Pacto para {name}`
- **nl** Nederlands: `Ook de naam van het personage in het Verbond wijzigen in {name}`
- **pl** Polski: `Zmień też imię postaci w Przymierzu na {name}`
- **ru** Русский: `Также изменить имя персонажа в Завете на {name}`
- **tr** Türkçe: `Karakterin Ahit'teki adını da {name} olarak değiştir`
- **ar** العربية: `تغيير اسم الشخصية في الميثاق أيضًا إلى {name}`
- **hi** हिन्दी: `अनुबंध में भी पात्र का नाम बदलकर {name} करें`
- **mr** मराठी: `करारातही पात्राचे नाव बदलून {name} करा`
- **ja** 日本語: `盟約の登場人物名も {name} に変える`
- **zh-Hans** 简体中文: `同时把盟约中的角色名改为 {name}`
### `ws.rename.go`

- **en** (source, Claude's): Rename ({n})
- **es** Español: `Renombrar ({n})`
- **fr** Français: `Renommer ({n})`
- **de** Deutsch: `Umbenennen ({n})`
- **it** Italiano: `Rinomina ({n})`
- **pt** Português: `Mudar o nome ({n})`
- **nl** Nederlands: `Hernoemen ({n})`
- **pl** Polski: `Zmień imię ({n})`
- **ru** Русский: `Переименовать ({n})`
- **tr** Türkçe: `Yeniden adlandır ({n})`
- **ar** العربية: `إعادة التسمية ({n})`
- **hi** हिन्दी: `नाम बदलें ({n})`
- **mr** मराठी: `नाव बदला ({n})`
- **ja** 日本語: `名前を変える（{n}）`
- **zh-Hans** 简体中文: `改名（{n}）`
### `ws.rename.cancel`

- **en** (source, Claude's): Cancel
- **es** Español: `Cancelar`
- **fr** Français: `Annuler`
- **de** Deutsch: `Abbrechen`
- **it** Italiano: `Annulla`
- **pt** Português: `Cancelar`
- **nl** Nederlands: `Annuleren`
- **pl** Polski: `Anuluj`
- **ru** Русский: `Отмена`
- **tr** Türkçe: `İptal`
- **ar** العربية: `إلغاء`
- **hi** हिन्दी: `रद्द करें`
- **mr** मराठी: `रद्द करा`
- **ja** 日本語: `キャンセル`
- **zh-Hans** 简体中文: `取消`
### `ws.rename.done`

- **en** (source, Claude's): Renamed in the manuscript: {n}
- **es** Español: `Renombrado en el manuscrito: {n}`
- **fr** Français: `Renommé dans le manuscrit : {n}`
- **de** Deutsch: `Im Manuskript umbenannt: {n}`
- **it** Italiano: `Rinominato nel manoscritto: {n}`
- **pt** Português: `Nome mudado no manuscrito: {n}`
- **nl** Nederlands: `Hernoemd in het manuscript: {n}`
- **pl** Polski: `Zmieniono w rękopisie: {n}`
- **ru** Русский: `Переименовано в рукописи: {n}`
- **tr** Türkçe: `Müsveddede yeniden adlandırıldı: {n}`
- **ar** العربية: `أُعيدت التسمية في المخطوطة: {n}`
- **hi** हिन्दी: `पांडुलिपि में नाम बदले गए: {n}`
- **mr** मराठी: `हस्तलिखितात नाव बदलले: {n}`
- **ja** 日本語: `原稿の中で名前を変えました: {n}`
- **zh-Hans** 简体中文: `已在书稿中改名：{n}`
### `ws.rename.undoChanged`

- **en** (source, Claude's): Undo put the rest back. {n} changed after the rename, so they were left as they are; the History snapshot from before the rename still has them.
- **es** Español: `Deshacer devolvió el resto. {n} cambiaron después del cambio de nombre y se dejaron como están; la instantánea del Historial de antes del cambio todavía los conserva.`
- **fr** Français: `Annuler a rétabli le reste. {n} ont changé après le changement de nom et ont été laissés tels quels ; l’instantané de l’Historique d’avant le changement les contient encore.`
- **de** Deutsch: `Rückgängig hat den Rest wiederhergestellt. {n} wurden nach dem Umbenennen geändert und bleiben, wie sie sind; der Verlaufs-Schnappschuss von vor dem Umbenennen enthält sie noch.`
- **it** Italiano: `Annulla ha rimesso a posto il resto. {n} sono cambiati dopo la rinomina e sono stati lasciati come sono; l’istantanea della Cronologia di prima della rinomina li conserva ancora.`
- **pt** Português: `Anular repôs o resto. {n} mudaram depois da alteração do nome e ficaram como estão; o instantâneo do Histórico de antes da alteração ainda os guarda.`
- **nl** Nederlands: `Ongedaan maken zette de rest terug. {n} zijn na het hernoemen gewijzigd en zijn gebleven zoals ze zijn; de momentopname in Geschiedenis van vóór het hernoemen bevat ze nog.`
- **pl** Polski: `Cofnij przywróciło resztę. Zmienione po zmianie imienia: {n}; zostały bez zmian, a migawka w Historii sprzed zmiany imienia nadal je przechowuje.`
- **ru** Русский: `«Отменить» вернуло остальное. Изменено после переименования: {n}; эти места оставлены как есть, а снимок в Истории до переименования всё ещё их хранит.`
- **tr** Türkçe: `Geri al geri kalanını eski haline getirdi. Yeniden adlandırmadan sonra değişen: {n}; bunlar olduğu gibi bırakıldı, yeniden adlandırmadan önceki Geçmiş anlık görüntüsü onları hâlâ saklıyor.`
- **ar** العربية: `أعاد التراجع الباقي. تغيّر بعد إعادة التسمية: {n}؛ تُركت كما هي، ولقطة السجل من قبل إعادة التسمية ما زالت تحفظها.`
- **hi** हिन्दी: `पहले जैसा करें ने बाकी सब वापस कर दिया। नाम बदलने के बाद बदली गई जगहें: {n}; वे वैसी ही छोड़ दी गईं, और नाम बदलने से पहले का इतिहास स्नैपशॉट उन्हें अब भी रखता है।`
- **mr** मराठी: `पूर्ववत करा ने बाकीचे परत आणले. नाव बदलल्यानंतर बदललेल्या जागा: {n}; त्या तशाच ठेवल्या, आणि नाव बदलण्यापूर्वीचा इतिहास स्नॅपशॉट त्या अजून जपून ठेवतो.`
- **ja** 日本語: `残りは「元に戻す」で戻しました。名前を変えた後に変更された {n} か所はそのままにしています。名前を変える前の履歴スナップショットにはまだ残っています。`
- **zh-Hans** 简体中文: `“撤销”已恢复其余部分。改名后又被修改的 {n} 处保持原样；改名前的历史快照仍然保留着它们。`
### `ws.rename.stale`

- **en** (source, Claude's): The book changed after the list was made, so nothing was renamed. Open Rename again for a fresh list.
- **es** Español: `El libro cambió después de hacer la lista, así que no se ha renombrado nada. Abre Renombrar de nuevo para una lista nueva.`
- **fr** Français: `Le livre a changé après la création de la liste ; rien n’a donc été renommé. Rouvrez Renommer pour une nouvelle liste.`
- **de** Deutsch: `Das Buch hat sich geändert, nachdem die Liste erstellt wurde, daher wurde nichts umbenannt. Öffnen Sie Umbenennen erneut für eine neue Liste.`
- **it** Italiano: `Il libro è cambiato dopo che l’elenco è stato fatto, quindi non è stato rinominato nulla. Riapri Rinomina per un elenco nuovo.`
- **pt** Português: `O livro mudou depois de a lista ser feita, por isso nada foi alterado. Abra de novo Mudar o nome para uma lista nova.`
- **nl** Nederlands: `Het boek is gewijzigd nadat de lijst gemaakt werd, dus er is niets hernoemd. Open Hernoemen opnieuw voor een nieuwe lijst.`
- **pl** Polski: `Książka zmieniła się po utworzeniu listy, więc nic nie zostało zmienione. Otwórz Zmień imię ponownie, aby dostać nową listę.`
- **ru** Русский: `Книга изменилась после того, как был составлен список, поэтому ничего не переименовано. Откройте «Переименовать» снова, чтобы получить новый список.`
- **tr** Türkçe: `Liste hazırlandıktan sonra kitap değişti, bu yüzden hiçbir şey yeniden adlandırılmadı. Yeni bir liste için Yeniden adlandır'ı tekrar açın.`
- **ar** العربية: `تغيّر الكتاب بعد إعداد القائمة، لذا لم تُغيَّر أي تسمية. افتح إعادة التسمية مجددًا للحصول على قائمة جديدة.`
- **hi** हिन्दी: `सूची बनने के बाद किताब बदल गई, इसलिए कोई नाम नहीं बदला गया। नई सूची के लिए नाम बदलें फिर से खोलें।`
- **mr** मराठी: `यादी तयार झाल्यानंतर पुस्तक बदलले, म्हणून कोणतेही नाव बदलले नाही. नवी यादी मिळवण्यासाठी नाव बदला पुन्हा उघडा.`
- **ja** 日本語: `一覧を作った後に本が変わったため、名前は変えていません。新しい一覧を作るには「名前を変える」をもう一度開いてください。`
- **zh-Hans** 简体中文: `列表生成后书有了改动，所以没有改动任何名字。请重新打开“改名”获取新的列表。`
### `ws.err.unknown`

- **en** (source, Claude's): That didn't change the book. Try again.
- **es** Español: `El libro no ha cambiado. Inténtalo de nuevo.`
- **fr** Français: `Le livre n’a pas été modifié. Réessayez.`
- **de** Deutsch: `Das Buch wurde nicht geändert. Versuchen Sie es noch einmal.`
- **it** Italiano: `Il libro non è cambiato. Riprova.`
- **pt** Português: `O livro não foi alterado. Tente de novo.`
- **nl** Nederlands: `Het boek is niet gewijzigd. Probeer het opnieuw.`
- **pl** Polski: `Książka nie została zmieniona. Spróbuj ponownie.`
- **ru** Русский: `Книга не изменилась. Попробуйте ещё раз.`
- **tr** Türkçe: `Kitap değişmedi. Yeniden deneyin.`
- **ar** العربية: `لم يتغيّر الكتاب. حاول مجددًا.`
- **hi** हिन्दी: `किताब नहीं बदली। फिर कोशिश करें।`
- **mr** मराठी: `पुस्तक बदलले नाही. पुन्हा प्रयत्न करा.`
- **ja** 日本語: `本は変更されませんでした。もう一度お試しください。`
- **zh-Hans** 简体中文: `书没有改动。请再试一次。`
### `history.auto.wsrename`

- **en** (source, Claude's): Before a rename from the Workshop
- **es** Español: `Antes de renombrar desde el Taller`
- **fr** Français: `Avant un changement de nom depuis l’Atelier`
- **de** Deutsch: `Vor einer Umbenennung aus der Werkstatt`
- **it** Italiano: `Prima di una rinomina dalla Bottega`
- **pt** Português: `Antes de uma mudança de nome a partir da Oficina`
- **nl** Nederlands: `Vóór het hernoemen vanuit de Werkplaats`
- **pl** Polski: `Przed zmianą imienia z Warsztatu`
- **ru** Русский: `Перед переименованием из Мастерской`
- **tr** Türkçe: `Atölyeden bir yeniden adlandırmadan önce`
- **ar** العربية: `قبل إعادة تسمية من الورشة`
- **hi** हिन्दी: `कार्यशाला से नाम बदलने से पहले`
- **mr** मराठी: `कार्यशाळेतून नाव बदलण्यापूर्वी`
- **ja** 日本語: `工房から名前を変える前`
- **zh-Hans** 简体中文: `从工坊改名之前`
### `history.auto.wsremove`

- **en** (source, Claude's): Before removing a name from the Workshop
- **es** Español: `Antes de quitar un nombre del Taller`
- **fr** Français: `Avant de retirer un nom de l’Atelier`
- **de** Deutsch: `Vor dem Entfernen eines Namens aus der Werkstatt`
- **it** Italiano: `Prima di togliere un nome dalla Bottega`
- **pt** Português: `Antes de retirar um nome da Oficina`
- **nl** Nederlands: `Vóór het verwijderen van een naam uit de Werkplaats`
- **pl** Polski: `Przed usunięciem imienia z Warsztatu`
- **ru** Русский: `Перед удалением имени из Мастерской`
- **tr** Türkçe: `Atölyeden bir ad kaldırılmadan önce`
- **ar** العربية: `قبل حذف اسم من الورشة`
- **hi** हिन्दी: `कार्यशाला से कोई नाम हटाने से पहले`
- **mr** मराठी: `कार्यशाळेतून एखादे नाव काढण्यापूर्वी`
- **ja** 日本語: `工房から名前を外す前`
- **zh-Hans** 简体中文: `从工坊移除名字之前`
### `ws.presetsHint`

- **en** (source, Claude's): Pick a sample story setup: it fills Genre, Era and Premise and generates at once.
- **es** Español: `Elige un planteamiento de ejemplo: rellena Género literario, Época y Premisa y genera al momento.`
- **fr** Français: `Choisissez un exemple d’histoire : il remplit Genre littéraire, Époque et Prémisse et lance la génération.`
- **de** Deutsch: `Wählen Sie eine Beispiel-Ausgangslage: Sie füllt Genre, Epoche und Prämisse aus und erzeugt sofort.`
- **it** Italiano: `Scegli uno spunto di storia: compila Genere, Epoca e Premessa e genera subito.`
- **pt** Português: `Escolha um exemplo de história: preenche Gênero, Época e Premissa e gera de imediato.`
- **nl** Nederlands: `Kies een voorbeeldverhaal: het vult Genre, Tijdperk en Premisse in en genereert meteen.`
- **pl** Polski: `Wybierz przykładowy zarys historii: wypełni Gatunek, Epokę i Założenie i od razu wygeneruje.`
- **ru** Русский: `Выберите пример истории: он заполнит Жанр, Эпоху и Завязку и сразу создаст варианты.`
- **tr** Türkçe: `Bir örnek hikâye kurgusu seçin: Tür, Dönem ve Önerme alanlarını doldurur ve hemen üretir.`
- **ar** العربية: `اختر منطلقًا قصصيًا نموذجيًا: يملأ النوع الأدبي والحقبة والفكرة ويولّد على الفور.`
- **hi** हिन्दी: `कोई नमूना कहानी-ढाँचा चुनें: यह विधा, काल और आधार भरकर तुरंत बनाता है।`
- **mr** मराठी: `एखादी नमुना कथा-मांडणी निवडा: ती साहित्यप्रकार, काळ आणि मूळ कल्पना भरून लगेच तयार करते.`
- **ja** 日本語: `物語の設定例を選ぶと、ジャンル・時代・前提が入り、すぐに生成します。`
- **zh-Hans** 简体中文: `选一个故事设定示例：它会填好题材、时代和前提并立即生成。`
### `ws.err.noSection`

- **en** (source, Claude's): That chapter is no longer in the book.
- **es** Español: `Ese capítulo ya no está en el libro.`
- **fr** Français: `Ce chapitre n’est plus dans le livre.`
- **de** Deutsch: `Dieses Kapitel ist nicht mehr im Buch.`
- **it** Italiano: `Quel capitolo non è più nel libro.`
- **pt** Português: `Esse capítulo já não está no livro.`
- **nl** Nederlands: `Dat hoofdstuk staat niet meer in het boek.`
- **pl** Polski: `Tego rozdziału nie ma już w książce.`
- **ru** Русский: `Этой главы больше нет в книге.`
- **tr** Türkçe: `O bölüm artık kitapta değil.`
- **ar** العربية: `هذا الفصل لم يعد في الكتاب.`
- **hi** हिन्दी: `वह अध्याय अब किताब में नहीं है।`
- **mr** मराठी: `ते प्रकरण आता पुस्तकात नाही.`
- **ja** 日本語: `その章はもう本の中にありません。`
- **zh-Hans** 简体中文: `那一章已经不在书中了。`
### `ws.err.noText`

- **en** (source, Claude's): This page has no text to add to.
- **es** Español: `Esta página no tiene texto al que añadir.`
- **fr** Français: `Cette page n’a pas de texte auquel ajouter.`
- **de** Deutsch: `Diese Seite hat keinen Text, an den etwas angefügt werden könnte.`
- **it** Italiano: `Questa pagina non ha testo a cui aggiungere.`
- **pt** Português: `Esta página não tem texto ao qual acrescentar.`
- **nl** Nederlands: `Deze pagina heeft geen tekst om iets aan toe te voegen.`
- **pl** Polski: `Ta strona nie ma tekstu, do którego można coś dodać.`
- **ru** Русский: `На этой странице нет текста, к которому можно что-то добавить.`
- **tr** Türkçe: `Bu sayfada ekleme yapılacak bir metin yok.`
- **ar** العربية: `ليس في هذه الصفحة نص يمكن الإضافة إليه.`
- **hi** हिन्दी: `इस पेज पर जोड़ने के लिए कोई पाठ नहीं है।`
- **mr** मराठी: `या पानावर भर घालण्यासाठी मजकूर नाही.`
- **ja** 日本語: `このページには付け加える本文がありません。`
- **zh-Hans** 简体中文: `这一页没有可以添加内容的正文。`
### `ws.err.notArrived`

- **en** (source, Claude's): This chapter's text hasn't arrived in this tab yet. Try again in a moment.
- **es** Español: `El texto de este capítulo aún no ha llegado a esta pestaña. Inténtalo de nuevo en un momento.`
- **fr** Français: `Le texte de ce chapitre n’est pas encore arrivé dans cet onglet. Réessayez dans un instant.`
- **de** Deutsch: `Der Text dieses Kapitels ist in diesem Tab noch nicht angekommen. Versuchen Sie es gleich noch einmal.`
- **it** Italiano: `Il testo di questo capitolo non è ancora arrivato in questa scheda. Riprova tra un momento.`
- **pt** Português: `O texto deste capítulo ainda não chegou a este separador. Tente de novo daqui a pouco.`
- **nl** Nederlands: `De tekst van dit hoofdstuk is nog niet in dit tabblad aangekomen. Probeer het zo meteen opnieuw.`
- **pl** Polski: `Tekst tego rozdziału nie dotarł jeszcze do tej karty. Spróbuj ponownie za chwilę.`
- **ru** Русский: `Текст этой главы ещё не пришёл в эту вкладку. Попробуйте ещё раз через минуту.`
- **tr** Türkçe: `Bu bölümün metni bu sekmeye henüz gelmedi. Birazdan yeniden deneyin.`
- **ar** العربية: `نص هذا الفصل لم يصل إلى هذا التبويب بعد. حاول مجددًا بعد قليل.`
- **hi** हिन्दी: `इस अध्याय का पाठ अभी इस टैब में नहीं पहुँचा है। थोड़ी देर में फिर कोशिश करें।`
- **mr** मराठी: `या प्रकरणाचा मजकूर अजून या टॅबमध्ये आलेला नाही. थोड्या वेळाने पुन्हा प्रयत्न करा.`
- **ja** 日本語: `この章の本文がまだこのタブに届いていません。少し待ってからもう一度お試しください。`
- **zh-Hans** 简体中文: `这一章的正文还没有到达这个标签页。请稍后再试。`
### `ws.err.generate`

- **en** (source, Claude's): The generator couldn't make a batch with these settings. Change a setting or the seed and try again.
- **es** Español: `El generador no pudo crear una tanda con estos ajustes. Cambia un ajuste o la semilla y vuelve a intentarlo.`
- **fr** Français: `Le générateur n’a pas pu créer de série avec ces réglages. Changez un réglage ou la graine et réessayez.`
- **de** Deutsch: `Mit diesen Einstellungen konnte der Generator keine Runde erzeugen. Ändern Sie eine Einstellung oder den Seed und versuchen Sie es erneut.`
- **it** Italiano: `Il generatore non è riuscito a creare una serie con queste impostazioni. Cambia un’impostazione o il seme e riprova.`
- **pt** Português: `O gerador não conseguiu fazer uma série com estas definições. Mude uma definição ou a semente e tente de novo.`
- **nl** Nederlands: `De generator kon met deze instellingen geen reeks maken. Wijzig een instelling of de seed en probeer het opnieuw.`
- **pl** Polski: `Generator nie zdołał utworzyć serii z tymi ustawieniami. Zmień ustawienie albo ziarno i spróbuj ponownie.`
- **ru** Русский: `С этими настройками генератор не смог создать серию. Измените настройку или зерно и попробуйте снова.`
- **tr** Türkçe: `Üretici bu ayarlarla bir seri oluşturamadı. Bir ayarı ya da tohumu değiştirip yeniden deneyin.`
- **ar** العربية: `لم يتمكن المولّد من إعداد دفعة بهذه الإعدادات. غيّر إعدادًا أو البذرة وحاول مجددًا.`
- **hi** हिन्दी: `इन सेटिंग से जनरेटर कोई खेप नहीं बना सका। कोई सेटिंग या बीज बदलें और फिर कोशिश करें।`
- **mr** मराठी: `या सेटिंग्जसह जनरेटरला संच तयार करता आला नाही. एखादी सेटिंग किंवा बीज बदला आणि पुन्हा प्रयत्न करा.`
- **ja** 日本語: `この設定では生成できませんでした。設定かシードを変えて、もう一度お試しください。`
- **zh-Hans** 简体中文: `生成器无法用这些设置生成一批。请更改某个设置或种子后再试。`
### `ws.eraName.modern`

- **en** (source, Claude's): Modern
- **es** Español: `Actual`
- **fr** Français: `Contemporain`
- **de** Deutsch: `Gegenwart`
- **it** Italiano: `Contemporaneo`
- **pt** Português: `Atual`
- **nl** Nederlands: `Hedendaags`
- **pl** Polski: `Współczesność`
- **ru** Русский: `Современность`
- **tr** Türkçe: `Günümüz`
- **ar** العربية: `العصر الحديث`
- **hi** हिन्दी: `आधुनिक`
- **mr** मराठी: `आधुनिक`
- **ja** 日本語: `現代`
- **zh-Hans** 简体中文: `现代`
### `ws.eraName.victorian`

- **en** (source, Claude's): Victorian
- **es** Español: `Victoriana`
- **fr** Français: `Victorien`
- **de** Deutsch: `Viktorianisch`
- **it** Italiano: `Vittoriano`
- **pt** Português: `Vitoriana`
- **nl** Nederlands: `Victoriaans`
- **pl** Polski: `Epoka wiktoriańska`
- **ru** Русский: `Викторианская эпоха`
- **tr** Türkçe: `Viktorya dönemi`
- **ar** العربية: `العصر الفيكتوري`
- **hi** हिन्दी: `विक्टोरियाई`
- **mr** मराठी: `व्हिक्टोरियन`
- **ja** 日本語: `ヴィクトリア朝`
- **zh-Hans** 简体中文: `维多利亚时代`
### `ws.eraName.regency`

- **en** (source, Claude's): Regency
- **es** Español: `Regencia`
- **fr** Français: `Régence`
- **de** Deutsch: `Regency`
- **it** Italiano: `Reggenza`
- **pt** Português: `Regência`
- **nl** Nederlands: `Regency`
- **pl** Polski: `Epoka regencji`
- **ru** Русский: `Эпоха Регентства`
- **tr** Türkçe: `Regency dönemi`
- **ar** العربية: `عصر الوصاية`
- **hi** हिन्दी: `रीजेंसी`
- **mr** मराठी: `रीजन्सी`
- **ja** 日本語: `摂政時代`
- **zh-Hans** 简体中文: `摄政时期`
### `ws.eraName.medieval`

- **en** (source, Claude's): Medieval
- **es** Español: `Medieval`
- **fr** Français: `Médiéval`
- **de** Deutsch: `Mittelalter`
- **it** Italiano: `Medievale`
- **pt** Português: `Medieval`
- **nl** Nederlands: `Middeleeuws`
- **pl** Polski: `Średniowiecze`
- **ru** Русский: `Средневековье`
- **tr** Türkçe: `Orta Çağ`
- **ar** العربية: `العصور الوسطى`
- **hi** हिन्दी: `मध्यकालीन`
- **mr** मराठी: `मध्ययुगीन`
- **ja** 日本語: `中世`
- **zh-Hans** 简体中文: `中世纪`
### `ws.eraName.1920sNoir`

- **en** (source, Claude's): 1920s Noir
- **es** Español: `Novela negra de los años veinte`
- **fr** Français: `Polar des années 1920`
- **de** Deutsch: `Noir der 1920er`
- **it** Italiano: `Noir anni Venti`
- **pt** Português: `Policial negro dos anos 20`
- **nl** Nederlands: `Noir uit de jaren 20`
- **pl** Polski: `Kryminał noir lat 20.`
- **ru** Русский: `Нуар 1920-х`
- **tr** Türkçe: `1920'lerin kara romanı`
- **ar** العربية: `قصص الجريمة السوداء في العشرينيات`
- **hi** हिन्दी: `1920 के दशक का नोयर`
- **mr** मराठी: `1920 च्या दशकातील नोयर`
- **ja** 日本語: `1920年代ノワール`
- **zh-Hans** 简体中文: `1920年代黑色小说`
### `ws.eraName.1960sColdWar`

- **en** (source, Claude's): 1960s Cold War
- **es** Español: `Guerra Fría, años sesenta`
- **fr** Français: `Guerre froide, années 1960`
- **de** Deutsch: `Kalter Krieg, 1960er`
- **it** Italiano: `Guerra fredda, anni Sessanta`
- **pt** Português: `Guerra Fria, anos 60`
- **nl** Nederlands: `Koude Oorlog, jaren 60`
- **pl** Polski: `Zimna wojna, lata 60.`
- **ru** Русский: `Холодная война, 1960-е`
- **tr** Türkçe: `Soğuk Savaş, 1960'lar`
- **ar** العربية: `الحرب الباردة، الستينيات`
- **hi** हिन्दी: `शीत युद्ध, 1960 का दशक`
- **mr** मराठी: `शीतयुद्ध, 1960 चे दशक`
- **ja** 日本語: `冷戦期・1960年代`
- **zh-Hans** 简体中文: `冷战，1960年代`
### `ws.eraName.nearFuture`

- **en** (source, Claude's): Near Future
- **es** Español: `Futuro cercano`
- **fr** Français: `Futur proche`
- **de** Deutsch: `Nahe Zukunft`
- **it** Italiano: `Futuro prossimo`
- **pt** Português: `Futuro próximo`
- **nl** Nederlands: `Nabije toekomst`
- **pl** Polski: `Bliska przyszłość`
- **ru** Русский: `Ближайшее будущее`
- **tr** Türkçe: `Yakın gelecek`
- **ar** العربية: `المستقبل القريب`
- **hi** हिन्दी: `निकट भविष्य`
- **mr** मराठी: `नजीकचे भविष्य`
- **ja** 日本語: `近未来`
- **zh-Hans** 简体中文: `近未来`
### `ws.eraName.fantasyGothic`

- **en** (source, Claude's): Fantasy Gothic
- **es** Español: `Fantasía gótica`
- **fr** Français: `Fantasy gothique`
- **de** Deutsch: `Gothic Fantasy`
- **it** Italiano: `Fantasy gotico`
- **pt** Português: `Fantasia gótica`
- **nl** Nederlands: `Gotische fantasy`
- **pl** Polski: `Fantasy gotycka`
- **ru** Русский: `Готическое фэнтези`
- **tr** Türkçe: `Gotik fantastik`
- **ar** العربية: `الفانتازيا القوطية`
- **hi** हिन्दी: `गॉथिक फ़ैंटेसी`
- **mr** मराठी: `गॉथिक फँटसी`
- **ja** 日本語: `ゴシック・ファンタジー`
- **zh-Hans** 简体中文: `哥特奇幻`
### `ws.eraName.1920s`

- **en** (source, Claude's): 1920s
- **es** Español: `Años veinte`
- **fr** Français: `Années 1920`
- **de** Deutsch: `1920er`
- **it** Italiano: `Anni Venti`
- **pt** Português: `Anos 20`
- **nl** Nederlands: `Jaren 20`
- **pl** Polski: `Lata 20.`
- **ru** Русский: `1920-е`
- **tr** Türkçe: `1920'ler`
- **ar** العربية: `العشرينيات`
- **hi** हिन्दी: `1920 का दशक`
- **mr** मराठी: `1920 चे दशक`
- **ja** 日本語: `1920年代`
- **zh-Hans** 简体中文: `1920年代`
### `ws.eraName.1960s`

- **en** (source, Claude's): 1960s
- **es** Español: `Años sesenta`
- **fr** Français: `Années 1960`
- **de** Deutsch: `1960er`
- **it** Italiano: `Anni Sessanta`
- **pt** Português: `Anos 60`
- **nl** Nederlands: `Jaren 60`
- **pl** Polski: `Lata 60.`
- **ru** Русский: `1960-е`
- **tr** Türkçe: `1960'lar`
- **ar** العربية: `الستينيات`
- **hi** हिन्दी: `1960 का दशक`
- **mr** मराठी: `1960 चे दशक`
- **ja** 日本語: `1960年代`
- **zh-Hans** 简体中文: `1960年代`
### `ws.eraName.1890s`

- **en** (source, Claude's): 1890s
- **es** Español: `Década de 1890`
- **fr** Français: `Années 1890`
- **de** Deutsch: `1890er`
- **it** Italiano: `Anni 1890`
- **pt** Português: `Década de 1890`
- **nl** Nederlands: `Jaren 1890`
- **pl** Polski: `Lata 90. XIX wieku`
- **ru** Русский: `1890-е`
- **tr** Türkçe: `1890'lar`
- **ar** العربية: `تسعينيات القرن التاسع عشر`
- **hi** हिन्दी: `1890 का दशक`
- **mr** मराठी: `1890 चे दशक`
- **ja** 日本語: `1890年代`
- **zh-Hans** 简体中文: `1890年代`
### `ws.preset.harbour-ledger.label`

- **en** (source, Claude's): Maritime mystery · 1920s
- **es** Español: `Misterio marítimo · años veinte`
- **fr** Français: `Mystère maritime · années 1920`
- **de** Deutsch: `Maritimer Krimi · 1920er`
- **it** Italiano: `Mistero marittimo · anni Venti`
- **pt** Português: `Mistério marítimo · anos 20`
- **nl** Nederlands: `Maritiem mysterie · jaren 20`
- **pl** Polski: `Morska zagadka · lata 20.`
- **ru** Русский: `Морской детектив · 1920-е`
- **tr** Türkçe: `Denizcilik gizemi · 1920'ler`
- **ar** العربية: `لغز بحري · العشرينيات`
- **hi** हिन्दी: `समुद्री रहस्य · 1920 का दशक`
- **mr** मराठी: `सागरी रहस्य · 1920 चे दशक`
- **ja** 日本語: `海のミステリー · 1920年代`
- **zh-Hans** 简体中文: `海上悬疑 · 1920年代`
### `ws.preset.harbour-ledger.genre`

- **en** (source, Claude's): maritime mystery
- **es** Español: `misterio marítimo`
- **fr** Français: `mystère maritime`
- **de** Deutsch: `maritimer Krimi`
- **it** Italiano: `mistero marittimo`
- **pt** Português: `mistério marítimo`
- **nl** Nederlands: `maritiem mysterie`
- **pl** Polski: `morska zagadka`
- **ru** Русский: `морской детектив`
- **tr** Türkçe: `denizcilik gizemi`
- **ar** العربية: `لغز بحري`
- **hi** हिन्दी: `समुद्री रहस्य`
- **mr** मराठी: `सागरी रहस्य`
- **ja** 日本語: `海のミステリー`
- **zh-Hans** 简体中文: `海上悬疑`
### `ws.preset.harbour-ledger.premise`

- **en** (source, Claude's): a customs ledger with one missing page
- **es** Español: `un libro de aduanas al que le falta una página`
- **fr** Français: `un registre des douanes auquel il manque une page`
- **de** Deutsch: `ein Zollbuch, in dem eine Seite fehlt`
- **it** Italiano: `un registro doganale a cui manca una pagina`
- **pt** Português: `um livro da alfândega a que falta uma página`
- **nl** Nederlands: `een douaneregister waaruit één pagina ontbreekt`
- **pl** Polski: `księga celna, w której brakuje jednej strony`
- **ru** Русский: `таможенная книга, в которой не хватает одной страницы`
- **tr** Türkçe: `bir sayfası eksik bir gümrük defteri`
- **ar** العربية: `دفتر جمارك تنقصه صفحة واحدة`
- **hi** हिन्दी: `एक सीमा-शुल्क बही जिसका एक पन्ना गायब है`
- **mr** मराठी: `एक पान गहाळ असलेली जकात नोंदवही`
- **ja** 日本語: `1ページだけ抜けた税関の台帳`
- **zh-Hans** 简体中文: `一本少了一页的海关账簿`
### `ws.preset.border-crossing.label`

- **en** (source, Claude's): Cold War espionage · 1960s
- **es** Español: `Espionaje de la Guerra Fría · años sesenta`
- **fr** Français: `Espionnage de la guerre froide · années 1960`
- **de** Deutsch: `Spionage im Kalten Krieg · 1960er`
- **it** Italiano: `Spionaggio della guerra fredda · anni Sessanta`
- **pt** Português: `Espionagem da Guerra Fria · anos 60`
- **nl** Nederlands: `Spionage in de Koude Oorlog · jaren 60`
- **pl** Polski: `Szpiegostwo zimnej wojny · lata 60.`
- **ru** Русский: `Шпионаж времён холодной войны · 1960-е`
- **tr** Türkçe: `Soğuk Savaş casusluğu · 1960'lar`
- **ar** العربية: `تجسس الحرب الباردة · الستينيات`
- **hi** हिन्दी: `शीत युद्ध की जासूसी · 1960 का दशक`
- **mr** मराठी: `शीतयुद्धातील हेरगिरी · 1960 चे दशक`
- **ja** 日本語: `冷戦期の諜報 · 1960年代`
- **zh-Hans** 简体中文: `冷战谍战 · 1960年代`
### `ws.preset.border-crossing.genre`

- **en** (source, Claude's): espionage thriller
- **es** Español: `thriller de espionaje`
- **fr** Français: `thriller d’espionnage`
- **de** Deutsch: `Spionagethriller`
- **it** Italiano: `thriller di spionaggio`
- **pt** Português: `thriller de espionagem`
- **nl** Nederlands: `spionagethriller`
- **pl** Polski: `thriller szpiegowski`
- **ru** Русский: `шпионский триллер`
- **tr** Türkçe: `casusluk gerilimi`
- **ar** العربية: `رواية تجسس مثيرة`
- **hi** हिन्दी: `जासूसी थ्रिलर`
- **mr** मराठी: `हेरगिरी थरारकथा`
- **ja** 日本語: `スパイ・スリラー`
- **zh-Hans** 简体中文: `谍战惊悚`
### `ws.preset.border-crossing.premise`

- **en** (source, Claude's): an unsigned telegraph warning before a night train
- **es** Español: `un telegrama sin firma que avisa antes de un tren nocturno`
- **fr** Français: `un télégramme non signé qui avertit avant un train de nuit`
- **de** Deutsch: `ein unsigniertes Telegramm mit einer Warnung vor einem Nachtzug`
- **it** Italiano: `un telegramma senza firma che avverte prima di un treno notturno`
- **pt** Português: `um telegrama sem assinatura com um aviso antes de um comboio noturno`
- **nl** Nederlands: `een ongetekend telegram met een waarschuwing vóór een nachttrein`
- **pl** Polski: `niepodpisany telegram z ostrzeżeniem przed nocnym pociągiem`
- **ru** Русский: `неподписанная телеграмма с предупреждением перед ночным поездом`
- **tr** Türkçe: `bir gece treninden önce uyaran imzasız bir telgraf`
- **ar** العربية: `برقية بلا توقيع تحمل تحذيرًا قبل قطار ليلي`
- **hi** हिन्दी: `रात की ट्रेन से पहले चेतावनी देता एक बिना हस्ताक्षर का तार`
- **mr** मराठी: `रात्रीच्या गाडीआधी इशारा देणारी सही नसलेली तार`
- **ja** 日本語: `夜行列車の前に届いた署名のない警告の電報`
- **zh-Hans** 简体中文: `夜班火车出发前一封没有署名的警告电报`
### `ws.preset.family-house.label`

- **en** (source, Claude's): Quiet literary realism · Modern
- **es** Español: `Realismo literario sereno · actual`
- **fr** Français: `Réalisme littéraire tranquille · contemporain`
- **de** Deutsch: `Stiller literarischer Realismus · Gegenwart`
- **it** Italiano: `Realismo letterario quieto · contemporaneo`
- **pt** Português: `Realismo literário tranquilo · atual`
- **nl** Nederlands: `Stil literair realisme · hedendaags`
- **pl** Polski: `Cichy realizm literacki · współczesność`
- **ru** Русский: `Тихий литературный реализм · современность`
- **tr** Türkçe: `Sakin edebi gerçekçilik · günümüz`
- **ar** العربية: `واقعية أدبية هادئة · العصر الحديث`
- **hi** हिन्दी: `शांत साहित्यिक यथार्थवाद · आधुनिक`
- **mr** मराठी: `शांत साहित्यिक वास्तववाद · आधुनिक`
- **ja** 日本語: `静かな文学的リアリズム · 現代`
- **zh-Hans** 简体中文: `安静的文学现实主义 · 现代`
### `ws.preset.family-house.genre`

- **en** (source, Claude's): literary realism
- **es** Español: `realismo literario`
- **fr** Français: `réalisme littéraire`
- **de** Deutsch: `literarischer Realismus`
- **it** Italiano: `realismo letterario`
- **pt** Português: `realismo literário`
- **nl** Nederlands: `literair realisme`
- **pl** Polski: `realizm literacki`
- **ru** Русский: `литературный реализм`
- **tr** Türkçe: `edebi gerçekçilik`
- **ar** العربية: `واقعية أدبية`
- **hi** हिन्दी: `साहित्यिक यथार्थवाद`
- **mr** मराठी: `साहित्यिक वास्तववाद`
- **ja** 日本語: `文学的リアリズム`
- **zh-Hans** 简体中文: `文学现实主义`
### `ws.preset.family-house.premise`

- **en** (source, Claude's): emptying a house after forty winters
- **es** Español: `vaciar una casa después de cuarenta inviernos`
- **fr** Français: `vider une maison après quarante hivers`
- **de** Deutsch: `ein Haus nach vierzig Wintern ausräumen`
- **it** Italiano: `svuotare una casa dopo quaranta inverni`
- **pt** Português: `esvaziar uma casa depois de quarenta invernos`
- **nl** Nederlands: `een huis leeghalen na veertig winters`
- **pl** Polski: `opróżnianie domu po czterdziestu zimach`
- **ru** Русский: `разбирать дом после сорока зим`
- **tr** Türkçe: `kırk kıştan sonra bir evi boşaltmak`
- **ar** العربية: `إفراغ بيت بعد أربعين شتاءً`
- **hi** हिन्दी: `चालीस सर्दियों के बाद एक घर खाली करना`
- **mr** मराठी: `चाळीस हिवाळ्यांनंतर एक घर रिकामे करणे`
- **ja** 日本語: `四十の冬を過ごした家を片づける`
- **zh-Hans** 简体中文: `在四十个冬天之后清空一座房子`
### `ws.preset.sealed-archive.label`

- **en** (source, Claude's): Historical archive · Victorian
- **es** Español: `Archivo histórico · época victoriana`
- **fr** Français: `Archives historiques · époque victorienne`
- **de** Deutsch: `Historisches Archiv · viktorianisch`
- **it** Italiano: `Archivio storico · età vittoriana`
- **pt** Português: `Arquivo histórico · época vitoriana`
- **nl** Nederlands: `Historisch archief · Victoriaans`
- **pl** Polski: `Archiwum historyczne · epoka wiktoriańska`
- **ru** Русский: `Исторический архив · викторианская эпоха`
- **tr** Türkçe: `Tarihî arşiv · Viktorya dönemi`
- **ar** العربية: `أرشيف تاريخي · العصر الفيكتوري`
- **hi** हिन्दी: `ऐतिहासिक अभिलेखागार · विक्टोरियाई`
- **mr** मराठी: `ऐतिहासिक दप्तर · व्हिक्टोरियन`
- **ja** 日本語: `歴史のアーカイブ · ヴィクトリア朝`
- **zh-Hans** 简体中文: `历史档案 · 维多利亚时代`
### `ws.preset.sealed-archive.genre`

- **en** (source, Claude's): historical fiction
- **es** Español: `novela histórica`
- **fr** Français: `roman historique`
- **de** Deutsch: `historischer Roman`
- **it** Italiano: `romanzo storico`
- **pt** Português: `romance histórico`
- **nl** Nederlands: `historische roman`
- **pl** Polski: `powieść historyczna`
- **ru** Русский: `исторический роман`
- **tr** Türkçe: `tarihî roman`
- **ar** العربية: `رواية تاريخية`
- **hi** हिन्दी: `ऐतिहासिक उपन्यास`
- **mr** मराठी: `ऐतिहासिक कादंबरी`
- **ja** 日本語: `歴史小説`
- **zh-Hans** 简体中文: `历史小说`
### `ws.preset.sealed-archive.premise`

- **en** (source, Claude's): two conflicting letters pinned to the same map
- **es** Español: `dos cartas contradictorias clavadas en el mismo mapa`
- **fr** Français: `deux lettres contradictoires épinglées sur la même carte`
- **de** Deutsch: `zwei widersprüchliche Briefe, an dieselbe Karte geheftet`
- **it** Italiano: `due lettere in contraddizione appuntate sulla stessa mappa`
- **pt** Português: `duas cartas contraditórias presas ao mesmo mapa`
- **nl** Nederlands: `twee tegenstrijdige brieven op dezelfde kaart geprikt`
- **pl** Polski: `dwa sprzeczne listy przypięte do tej samej mapy`
- **ru** Русский: `два противоречащих друг другу письма, приколотых к одной карте`
- **tr** Türkçe: `aynı haritaya iğnelenmiş birbiriyle çelişen iki mektup`
- **ar** العربية: `رسالتان متناقضتان مثبتتان على الخريطة نفسها`
- **hi** हिन्दी: `एक ही नक्शे पर टँकी दो परस्पर विरोधी चिट्ठियाँ`
- **mr** मराठी: `एकाच नकाशावर टाचणीने लावलेली दोन परस्परविरोधी पत्रे`
- **ja** 日本語: `同じ地図にピンで留められた食い違う二通の手紙`
- **zh-Hans** 简体中文: `钉在同一张地图上的两封相互矛盾的信`
### `ws.preset.glass-ferry.label`

- **en** (source, Claude's): Near-future transit · 2140s
- **es** Español: `Transporte del futuro cercano · década de 2140`
- **fr** Français: `Transports du futur proche · années 2140`
- **de** Deutsch: `Verkehr der nahen Zukunft · 2140er`
- **it** Italiano: `Trasporti del futuro prossimo · anni 2140`
- **pt** Português: `Transportes do futuro próximo · década de 2140`
- **nl** Nederlands: `Vervoer in de nabije toekomst · jaren 2140`
- **pl** Polski: `Transport bliskiej przyszłości · lata 2140.`
- **ru** Русский: `Транспорт ближайшего будущего · 2140-е`
- **tr** Türkçe: `Yakın gelecekte ulaşım · 2140'lar`
- **ar** العربية: `مواصلات المستقبل القريب · أربعينيات القرن الثاني والعشرين`
- **hi** हिन्दी: `निकट भविष्य का सफ़र · 2140 का दशक`
- **mr** मराठी: `नजीकच्या भविष्यातील प्रवास · 2140 चे दशक`
- **ja** 日本語: `近未来の交通 · 2140年代`
- **zh-Hans** 简体中文: `近未来交通 · 2140年代`
### `ws.preset.glass-ferry.genre`

- **en** (source, Claude's): speculative fiction
- **es** Español: `ficción especulativa`
- **fr** Français: `fiction spéculative`
- **de** Deutsch: `spekulative Fiktion`
- **it** Italiano: `narrativa speculativa`
- **pt** Português: `ficção especulativa`
- **nl** Nederlands: `speculatieve fictie`
- **pl** Polski: `fikcja spekulatywna`
- **ru** Русский: `спекулятивная проза`
- **tr** Türkçe: `spekülatif kurgu`
- **ar** العربية: `خيال تأملي`
- **hi** हिन्दी: `काल्पनिक-अनुमानित कथा`
- **mr** मराठी: `कल्पित विज्ञानकथा`
- **ja** 日本語: `スペキュレイティブ・フィクション`
- **zh-Hans** 简体中文: `推想小说`
### `ws.preset.glass-ferry.premise`

- **en** (source, Claude's): a coastal shuttle delayed past curfew
- **es** Español: `un transbordador costero retrasado hasta después del toque de queda`
- **fr** Français: `une navette côtière retardée au-delà du couvre-feu`
- **de** Deutsch: `ein Küstenshuttle, das bis nach der Sperrstunde aufgehalten wird`
- **it** Italiano: `una navetta costiera in ritardo oltre il coprifuoco`
- **pt** Português: `um vaivém costeiro atrasado para lá do recolher obrigatório`
- **nl** Nederlands: `een kustshuttle die tot na de avondklok vertraging heeft`
- **pl** Polski: `przybrzeżny wahadłowiec opóźniony do czasu po godzinie policyjnej`
- **ru** Русский: `береговой шаттл, задержанный до комендантского часа и после`
- **tr** Türkçe: `sokağa çıkma yasağı saatini geçecek kadar gecikmiş bir kıyı mekiği`
- **ar** العربية: `مكّوك ساحلي تأخر إلى ما بعد حظر التجول`
- **hi** हिन्दी: `कर्फ़्यू के बाद तक देर से चलती एक तटीय शटल`
- **mr** मराठी: `संचारबंदीनंतरपर्यंत रखडलेली एक किनारी शटल`
- **ja** 日本語: `夜間外出禁止の時刻を過ぎても遅れている沿岸シャトル`
- **zh-Hans** 简体中文: `一班延误到宵禁之后的沿海穿梭船`
### `ws.preset.mountain-parish.label`

- **en** (source, Claude's): Folk gothic · 1890s
- **es** Español: `Gótico rural · década de 1890`
- **fr** Français: `Gothique rural · années 1890`
- **de** Deutsch: `Ländliche Schauerromantik · 1890er`
- **it** Italiano: `Gotico rurale · anni 1890`
- **pt** Português: `Gótico rural · década de 1890`
- **nl** Nederlands: `Landelijke gotiek · jaren 1890`
- **pl** Polski: `Wiejski gotyk · lata 90. XIX wieku`
- **ru** Русский: `Деревенская готика · 1890-е`
- **tr** Türkçe: `Kırsal gotik · 1890'lar`
- **ar** العربية: `قوطية ريفية · تسعينيات القرن التاسع عشر`
- **hi** हिन्दी: `ग्रामीण गॉथिक · 1890 का दशक`
- **mr** मराठी: `ग्रामीण गॉथिक · 1890 चे दशक`
- **ja** 日本語: `田園ゴシック · 1890年代`
- **zh-Hans** 简体中文: `乡村哥特 · 1890年代`
### `ws.preset.mountain-parish.genre`

- **en** (source, Claude's): folk gothic
- **es** Español: `gótico rural`
- **fr** Français: `gothique rural`
- **de** Deutsch: `ländliche Schauerromantik`
- **it** Italiano: `gotico rurale`
- **pt** Português: `gótico rural`
- **nl** Nederlands: `landelijke gotiek`
- **pl** Polski: `wiejski gotyk`
- **ru** Русский: `деревенская готика`
- **tr** Türkçe: `kırsal gotik`
- **ar** العربية: `قوطية ريفية`
- **hi** हिन्दी: `ग्रामीण गॉथिक`
- **mr** मराठी: `ग्रामीण गॉथिक`
- **ja** 日本語: `田園ゴシック`
- **zh-Hans** 简体中文: `乡村哥特`
### `ws.preset.mountain-parish.premise`

- **en** (source, Claude's): a bell tower that rings before storms arrive
- **es** Español: `un campanario que suena antes de que lleguen las tormentas`
- **fr** Français: `un clocher qui sonne avant l’arrivée des tempêtes`
- **de** Deutsch: `ein Glockenturm, der läutet, bevor die Stürme kommen`
- **it** Italiano: `un campanile che suona prima che arrivino le tempeste`
- **pt** Português: `um campanário que toca antes de chegarem as tempestades`
- **nl** Nederlands: `een klokkentoren die luidt voordat de stormen komen`
- **pl** Polski: `dzwonnica, która bije, zanim nadejdą burze`
- **ru** Русский: `колокольня, которая звонит перед приходом бурь`
- **tr** Türkçe: `fırtınalar gelmeden önce çalan bir çan kulesi`
- **ar** العربية: `برج أجراس يدق قبل أن تصل العواصف`
- **hi** हिन्दी: `तूफ़ान आने से पहले बजने वाली एक घंटाघर की घंटी`
- **mr** मराठी: `वादळे येण्यापूर्वी वाजणारा एक घंटामनोरा`
- **ja** 日本語: `嵐が来る前に鳴る鐘楼`
- **zh-Hans** 简体中文: `一座在风暴来临前敲响的钟楼`
### `ws.preset.next-book-sequel.label`

- **en** (source, Claude's): Next book · Unresolved sequel
- **es** Español: `Siguiente libro · continuación pendiente`
- **fr** Français: `Livre suivant · suite à résoudre`
- **de** Deutsch: `Nächstes Buch · offene Fortsetzung`
- **it** Italiano: `Prossimo libro · seguito in sospeso`
- **pt** Português: `Próximo livro · continuação em aberto`
- **nl** Nederlands: `Volgend boek · onafgemaakt vervolg`
- **pl** Polski: `Następna książka · nierozwiązana kontynuacja`
- **ru** Русский: `Следующая книга · незавершённое продолжение`
- **tr** Türkçe: `Sonraki kitap · çözülmemiş devam`
- **ar** العربية: `الكتاب التالي · جزء ثانٍ لم يُحسم`
- **hi** हिन्दी: `अगली किताब · अधूरी अगली कड़ी`
- **mr** मराठी: `पुढचे पुस्तक · अपूर्ण पुढचा भाग`
- **ja** 日本語: `次の本 · 未解決の続編`
- **zh-Hans** 简体中文: `下一本书 · 悬而未决的续集`
### `ws.preset.next-book-sequel.genre`

- **en** (source, Claude's): historical mystery
- **es** Español: `misterio histórico`
- **fr** Français: `mystère historique`
- **de** Deutsch: `historischer Krimi`
- **it** Italiano: `giallo storico`
- **pt** Português: `mistério histórico`
- **nl** Nederlands: `historisch mysterie`
- **pl** Polski: `kryminał historyczny`
- **ru** Русский: `исторический детектив`
- **tr** Türkçe: `tarihî polisiye`
- **ar** العربية: `لغز تاريخي`
- **hi** हिन्दी: `ऐतिहासिक रहस्य`
- **mr** मराठी: `ऐतिहासिक रहस्य`
- **ja** 日本語: `歴史ミステリー`
- **zh-Hans** 简体中文: `历史悬疑`
### `ws.preset.next-book-sequel.premise`

- **en** (source, Claude's): the surviving witness from Book One receives an unsigned estate deed
- **es** Español: `el testigo superviviente del primer libro recibe una escritura de propiedad sin firmar`
- **fr** Français: `le témoin survivant du premier tome reçoit un acte de propriété non signé`
- **de** Deutsch: `die überlebende Zeugin aus Band eins erhält eine unsignierte Besitzurkunde`
- **it** Italiano: `il testimone sopravvissuto del primo libro riceve un atto di proprietà senza firma`
- **pt** Português: `a testemunha sobrevivente do primeiro livro recebe uma escritura de propriedade sem assinatura`
- **nl** Nederlands: `de overlevende getuige uit deel één krijgt een ongetekende eigendomsakte`
- **pl** Polski: `ocalały świadek z pierwszego tomu dostaje niepodpisany akt własności`
- **ru** Русский: `уцелевший свидетель из первой книги получает неподписанную дарственную на поместье`
- **tr** Türkçe: `birinci kitaptan sağ kalan tanık imzasız bir mülk senedi alır`
- **ar** العربية: `الشاهد الناجي من الكتاب الأول يتلقى صك ملكية بلا توقيع`
- **hi** हिन्दी: `पहली किताब का बचा हुआ गवाह जागीर का एक बिना हस्ताक्षर का दस्तावेज़ पाता है`
- **mr** मराठी: `पहिल्या पुस्तकातील वाचलेल्या साक्षीदाराला इस्टेटीचे सही नसलेले खत मिळते`
- **ja** 日本語: `第一巻で生き残った証人が、署名のない地所の権利証書を受け取る`
- **zh-Hans** 简体中文: `第一部中幸存的证人收到一份没有签名的地产契据`
### `ws.preset.next-story-standalone.label`

- **en** (source, Claude's): Next story · Fresh standalone
- **es** Español: `Siguiente historia · independiente y nueva`
- **fr** Français: `Histoire suivante · nouveau roman indépendant`
- **de** Deutsch: `Nächste Geschichte · neu und eigenständig`
- **it** Italiano: `Prossima storia · nuova e autonoma`
- **pt** Português: `Próxima história · nova e independente`
- **nl** Nederlands: `Volgend verhaal · nieuw en op zichzelf`
- **pl** Polski: `Następna historia · nowa, osobna`
- **ru** Русский: `Следующая история · новая и самостоятельная`
- **tr** Türkçe: `Sonraki hikâye · yeni ve bağımsız`
- **ar** العربية: `القصة التالية · جديدة ومستقلة`
- **hi** हिन्दी: `अगली कहानी · नई और स्वतंत्र`
- **mr** मराठी: `पुढची कथा · नवी आणि स्वतंत्र`
- **ja** 日本語: `次の物語 · 新しい単独作品`
- **zh-Hans** 简体中文: `下一个故事 · 全新的独立作品`
### `ws.preset.next-story-standalone.genre`

- **en** (source, Claude's): contemporary drama
- **es** Español: `drama contemporáneo`
- **fr** Français: `drame contemporain`
- **de** Deutsch: `Gegenwartsdrama`
- **it** Italiano: `dramma contemporaneo`
- **pt** Português: `drama contemporâneo`
- **nl** Nederlands: `hedendaags drama`
- **pl** Polski: `dramat współczesny`
- **ru** Русский: `современная драма`
- **tr** Türkçe: `çağdaş dram`
- **ar** العربية: `دراما معاصرة`
- **hi** हिन्दी: `समकालीन नाटक`
- **mr** मराठी: `समकालीन नाट्य`
- **ja** 日本語: `現代ドラマ`
- **zh-Hans** 简体中文: `当代剧情`
### `ws.preset.next-story-standalone.premise`

- **en** (source, Claude's): two estranged siblings inherit a failing coastal bookshop
- **es** Español: `dos hermanos distanciados heredan una librería costera en apuros`
- **fr** Français: `un frère et une sœur brouillés héritent d’une librairie côtière en difficulté`
- **de** Deutsch: `zwei entfremdete Geschwister erben eine kriselnde Buchhandlung an der Küste`
- **it** Italiano: `due fratelli che non si parlano ereditano una libreria costiera in difficoltà`
- **pt** Português: `dois irmãos desavindos herdam uma livraria costeira em dificuldades`
- **nl** Nederlands: `een vervreemde broer en zus erven een noodlijdende boekwinkel aan de kust`
- **pl** Polski: `skłócone rodzeństwo dziedziczy podupadającą księgarnię nad morzem`
- **ru** Русский: `двое поссорившихся брата и сестры наследуют прогорающий книжный магазин на побережье`
- **tr** Türkçe: `küs iki kardeş batmakta olan bir sahil kitabevini miras alır`
- **ar** العربية: `شقيقان متخاصمان يرثان مكتبة ساحلية متعثرة`
- **hi** हिन्दी: `दो बिछड़े भाई-बहन तट पर एक डूबती किताबों की दुकान विरासत में पाते हैं`
- **mr** मराठी: `दुरावलेल्या दोन भावंडांना किनाऱ्यावरचे डबघाईला आलेले पुस्तकांचे दुकान वारशाने मिळते`
- **ja** 日本語: `疎遠だったきょうだいが、傾きかけた海辺の書店を相続する`
- **zh-Hans** 简体中文: `一对疏远的兄妹继承了一家经营困难的海边书店`

## 33. The indent ruler's Undo (1 key, 2026-12-02)

V on invitee feedback (2026-12-02): "there should be a way to go back in case the paragraphs are accidentally moved".
A move of the indent ruler sets the book's first-line indent, so every paragraph in the book moves, and V confirmed in
the browser that Ctrl+Z does not take it back (the editor's undo holds the chapter's text, not the book's style). Each
move the ruler writes now shows a toast that says what changed, book-wide, with an Undo button (`chop.undo`, already
signed off); after an Undo the toast is `chop.undone`, also already signed off. A run of moves is one toast from where
the run began. The one new key is in `client/index.html` `UI_STRINGS`: the `BEUK:rulerundo strings` block
(`RULERUNDO_STRINGS`, English and the 12 packs beside it, after the `BEUK:indentruler` strings block) and, for Hindi and
Marathi, the `BEUK:ui-hi-mr` block, after `indentRuler.blockNote`. **UNSIGNED. English is Claude's, for V to confirm in
the PR. All 14 other languages below are drafts written by Claude by hand: not approved, not read by a native speaker.**
No translation service or API was called. Each draft reuses the words its pack already has for "first-line indent"
(`indentRuler.marker`) and for "every paragraph in the book" (`indentRuler.hint`), both signed off (section 18).
Arabic's arrow is ← so it points from the old depth to the new one in right-to-left text. Numbered 33: sections 1 to
32 are taken.

### `rulerUndo.changed`

- **en** (source, Claude's): First-line indent {from} → {to}, for every paragraph in the book
- **es** Español: `Sangría de primera línea {from} → {to}, en todos los párrafos del libro`
- **fr** Français: `Renfoncement de première ligne {from} → {to}, pour tous les paragraphes du livre`
- **de** Deutsch: `Erstzeileneinzug {from} → {to}, für jeden Absatz im Buch`
- **it** Italiano: `Rientro della prima riga {from} → {to}, per tutti i paragrafi del libro`
- **pt** Português: `Avanço da primeira linha {from} → {to}, em todos os parágrafos do livro`
- **nl** Nederlands: `Inspringing eerste regel {from} → {to}, voor elke alinea in het boek`
- **pl** Polski: `Wcięcie pierwszego wiersza {from} → {to}, w każdym akapicie książki`
- **ru** Русский: `Красная строка {from} → {to} — во всех абзацах книги`
- **tr** Türkçe: `İlk satır girintisi {from} → {to}, kitaptaki her paragrafta`
- **ar** العربية: `المسافة البادئة للسطر الأول {from} ← {to}، في كل فقرات الكتاب`
- **hi** हिन्दी: `पहली लाइन का इंडेंट {from} → {to}, किताब के हर पैराग्राफ़ में`
- **mr** मराठी: `पहिल्या ओळीचा समास {from} → {to}, पुस्तकातील प्रत्येक परिच्छेदात`
- **ja** 日本語: `初行インデント {from} → {to}（本のすべての段落）`
- **zh-Hans** 简体中文: `首行缩进 {from} → {to}（书中每个段落）`

## 34. Fine-tune: the chapter title's size and spacing (10 keys, 2026-12-02)

V (2026-12-02): more typographic control for designers without making Beuk intimidating for a fresh writer. The
Typography Studio has a closed-by-default disclosure, "Fine-tune", under Chapter Header Style, with two controls of
three named steps each and no numbers on screen: the chapter title's size (Smaller, Standard, Larger) and its letter
spacing (Standard, Open, Wide), and one hint under the spacing ("Print always shows title spacing; some e-readers ignore
it.": Amazon's Kindle Publishing Guidelines 2026.3, section 18.1, list letter-spacing as supported; Kobo, Google Play
Books and Nook do not document it). The ten keys are in `client/index.html` `UI_STRINGS`: the `BEUK:finetune strings`
block (`FINETUNE_STRINGS`, English and the 12 packs beside it, after the `BEUK:rulerundo strings` block) and, for Hindi
and Marathi, the `BEUK:ui-hi-mr` block, after `rulerUndo.changed`. **UNSIGNED. English is Claude's, for V to confirm in
the PR. All 14 other languages below are drafts written by Claude by hand: not approved, not read by a native speaker.**
No translation service or API was called, and no language falls back to English.

How the drafts were made: each reuses the words its pack already has where it has them: "Standard" as `img.standard`
says it (so French, German and Italian keep "Standard", the same word as English, as their packs do), "Smaller" and
"Larger" from the book viewer's `bv.smaller` / `bv.larger`, "Size" from the theme creator's `creator.size`, "Title"
from `covermk.elTitle` / `creator.elTitle`, "Print" from `colour.tintNote` and "e-readers" from
`editor.backdropNote`. Letter spacing takes each language's typographic word where it has one (French interlettrage,
German Laufweite, Polish rozstrzelenie, Russian разрядка, Japanese 字間, Chinese 字距). The two "Standard" keys are
separate so a language can agree each with its own noun (Polish Standardowy / Standardowe, Russian Стандартный /
Стандартная, Marathi नेहमीचा / नेहमीचे). Numbered 34: sections 1 to 33 are taken.

### `type.fineTune`

- **en** (source, Claude's): Fine-tune
- **es** Español: `Ajuste fino`
- **fr** Français: `Réglages fins`
- **de** Deutsch: `Feinabstimmung`
- **it** Italiano: `Regolazione fine`
- **pt** Português: `Ajuste fino`
- **nl** Nederlands: `Fijnafstelling`
- **pl** Polski: `Dostrajanie`
- **ru** Русский: `Тонкая настройка`
- **tr** Türkçe: `İnce ayar`
- **ar** العربية: `ضبط دقيق`
- **hi** हिन्दी: `बारीक़ी से सेट करें`
- **mr** मराठी: `सूक्ष्म जुळवणी`
- **ja** 日本語: `微調整`
- **zh-Hans** 简体中文: `微调`

### `type.titleSize`

- **en** (source, Claude's): Title size
- **es** Español: `Tamaño del título`
- **fr** Français: `Taille du titre`
- **de** Deutsch: `Titelgröße`
- **it** Italiano: `Dimensione del titolo`
- **pt** Português: `Tamanho do título`
- **nl** Nederlands: `Titelgrootte`
- **pl** Polski: `Rozmiar tytułu`
- **ru** Русский: `Размер заголовка`
- **tr** Türkçe: `Başlık boyutu`
- **ar** العربية: `حجم العنوان`
- **hi** हिन्दी: `शीर्षक का साइज़`
- **mr** मराठी: `शीर्षकाचा आकार`
- **ja** 日本語: `タイトルのサイズ`
- **zh-Hans** 简体中文: `标题大小`

### `type.titleSizeSmaller`

- **en** (source, Claude's): Smaller
- **es** Español: `Más pequeño`
- **fr** Français: `Plus petite`
- **de** Deutsch: `Kleiner`
- **it** Italiano: `Più piccola`
- **pt** Português: `Mais pequeno`
- **nl** Nederlands: `Kleiner`
- **pl** Polski: `Mniejszy`
- **ru** Русский: `Меньше`
- **tr** Türkçe: `Daha küçük`
- **ar** العربية: `أصغر`
- **hi** हिन्दी: `छोटा`
- **mr** मराठी: `लहान`
- **ja** 日本語: `小さめ`
- **zh-Hans** 简体中文: `较小`

### `type.titleSizeStandard`

- **en** (source, Claude's): Standard
- **es** Español: `Estándar`
- **fr** Français: `Standard`
- **de** Deutsch: `Standard`
- **it** Italiano: `Standard`
- **pt** Português: `Padrão`
- **nl** Nederlands: `Standaard`
- **pl** Polski: `Standardowy`
- **ru** Русский: `Стандартный`
- **tr** Türkçe: `Standart`
- **ar** العربية: `قياسي`
- **hi** हिन्दी: `सामान्य`
- **mr** मराठी: `नेहमीचा`
- **ja** 日本語: `標準`
- **zh-Hans** 简体中文: `标准`

### `type.titleSizeLarger`

- **en** (source, Claude's): Larger
- **es** Español: `Más grande`
- **fr** Français: `Plus grande`
- **de** Deutsch: `Größer`
- **it** Italiano: `Più grande`
- **pt** Português: `Maior`
- **nl** Nederlands: `Groter`
- **pl** Polski: `Większy`
- **ru** Русский: `Больше`
- **tr** Türkçe: `Daha büyük`
- **ar** العربية: `أكبر`
- **hi** हिन्दी: `बड़ा`
- **mr** मराठी: `मोठा`
- **ja** 日本語: `大きめ`
- **zh-Hans** 简体中文: `较大`

### `type.titleSpacing`

- **en** (source, Claude's): Title spacing
- **es** Español: `Espaciado del título`
- **fr** Français: `Interlettrage du titre`
- **de** Deutsch: `Laufweite des Titels`
- **it** Italiano: `Spaziatura del titolo`
- **pt** Português: `Espaçamento do título`
- **nl** Nederlands: `Titelspatiëring`
- **pl** Polski: `Rozstrzelenie tytułu`
- **ru** Русский: `Разрядка заголовка`
- **tr** Türkçe: `Başlık harf aralığı`
- **ar** العربية: `تباعد أحرف العنوان`
- **hi** हिन्दी: `शीर्षक के अक्षरों की दूरी`
- **mr** मराठी: `शीर्षकातील अक्षरांमधील अंतर`
- **ja** 日本語: `タイトルの字間`
- **zh-Hans** 简体中文: `标题字距`

### `type.titleSpacingStandard`

- **en** (source, Claude's): Standard
- **es** Español: `Estándar`
- **fr** Français: `Standard`
- **de** Deutsch: `Standard`
- **it** Italiano: `Standard`
- **pt** Português: `Padrão`
- **nl** Nederlands: `Standaard`
- **pl** Polski: `Standardowe`
- **ru** Русский: `Стандартная`
- **tr** Türkçe: `Standart`
- **ar** العربية: `قياسي`
- **hi** हिन्दी: `सामान्य`
- **mr** मराठी: `नेहमीचे`
- **ja** 日本語: `標準`
- **zh-Hans** 简体中文: `标准`

### `type.titleSpacingOpen`

- **en** (source, Claude's): Open
- **es** Español: `Abierto`
- **fr** Français: `Aéré`
- **de** Deutsch: `Weit`
- **it** Italiano: `Ariosa`
- **pt** Português: `Aberto`
- **nl** Nederlands: `Ruim`
- **pl** Polski: `Lekkie`
- **ru** Русский: `Свободная`
- **tr** Türkçe: `Açık`
- **ar** العربية: `مريح`
- **hi** हिन्दी: `थोड़ी ज़्यादा`
- **mr** मराठी: `थोडे जास्त`
- **ja** 日本語: `ゆったり`
- **zh-Hans** 简体中文: `稍宽`

### `type.titleSpacingWide`

- **en** (source, Claude's): Wide
- **es** Español: `Amplio`
- **fr** Français: `Large`
- **de** Deutsch: `Sehr weit`
- **it** Italiano: `Ampia`
- **pt** Português: `Largo`
- **nl** Nederlands: `Breed`
- **pl** Polski: `Szerokie`
- **ru** Русский: `Широкая`
- **tr** Türkçe: `Geniş`
- **ar** العربية: `واسع`
- **hi** हिन्दी: `ज़्यादा`
- **mr** मराठी: `जास्त`
- **ja** 日本語: `広め`
- **zh-Hans** 简体中文: `宽`

### `type.titleSpacingHint`

- **en** (source, Claude's): Print always shows title spacing; some e-readers ignore it.
- **es** Español: `La impresión siempre muestra el espaciado del título; algunos lectores electrónicos lo ignoran.`
- **fr** Français: `L’impression montre toujours l’interlettrage du titre ; certaines liseuses l’ignorent.`
- **de** Deutsch: `Im Druck ist die Laufweite des Titels immer zu sehen; manche E-Reader ignorieren sie.`
- **it** Italiano: `La stampa mostra sempre la spaziatura del titolo; alcuni e-reader la ignorano.`
- **pt** Português: `A impressão mostra sempre o espaçamento do título; alguns leitores eletrónicos ignoram-no.`
- **nl** Nederlands: `In druk is de titelspatiëring altijd zichtbaar; sommige e-readers negeren die.`
- **pl** Polski: `W druku rozstrzelenie tytułu jest zawsze widoczne; niektóre czytniki je ignorują.`
- **ru** Русский: `В печати разрядка заголовка видна всегда; некоторые ридеры её игнорируют.`
- **tr** Türkçe: `Baskıda başlık harf aralığı her zaman görünür; bazı e-okuyucular onu yok sayar.`
- **ar** العربية: `يظهر تباعد أحرف العنوان دائمًا في الطباعة؛ وبعض أجهزة القراءة تتجاهله.`
- **hi** हिन्दी: `प्रिंट में शीर्षक के अक्षरों की दूरी हमेशा दिखती है; कुछ ई-रीडर इसे नहीं दिखाते।`
- **mr** मराठी: `प्रिंटमध्ये शीर्षकातील अक्षरांमधील अंतर नेहमी दिसते; काही ई-रीडर ते दाखवत नाहीत.`
- **ja** 日本語: `印刷では常にタイトルの字間が反映されます。一部の電子書籍リーダーでは無視されます。`
- **zh-Hans** 简体中文: `印刷时标题字距始终生效；有些电子阅读器会忽略它。`

## 35. The Workshop's way back: Remove from a chapter, Restore a previous title (20 keys, 2026-12-02)

V (2026-12-02): "Whatever we insert in the chapter from Workshop should also be deleted from the chapter from
Workshop." A saved document or image brief that was inserted into a chapter now offers "Remove from “<chapter>”"
while that chapter still holds the exact block it gained (once); when it changed since, is there more than once, or
its text has not arrived in the tab, the card says so in one line and offers nothing. A chapter name or book title
that was applied offers "Restore previous title" / "Restore previous book title" while the title still reads as
applied. Each asks first (`wsremove.removeAsk` / `wsremove.restoreAsk` / `wsremove.restoreBookAsk`, showing the block,
or the title and subtitle now and after), then History keeps a snapshot named `history.auto.wstakeback`, and the
message that follows has Undo. Reused, already in every pack: `ws.remove` (the Remove button), `ws.rename.cancel`,
`chop.undo`, `chop.undone`, `everych.back` (the line under the question), `covermk.elTitle` / `covermk.elSubtitle`
(the rows), `side.untitled` (a chapter with no title), `ws.err.notArrived` and `ws.err.noSection`. The keys are in
`src/i18n/strings/wsremove.json`; `npm run strings` writes them into `client/index.html` `UI_STRINGS` (the
`BEUK:wsremove strings` block, `WSREMOVE_STRINGS`, English and the 12 packs beside it) and, for Hindi and Marathi,
the `BEUK:ui-hi-mr` block. **UNSIGNED. English is Claude's, for V to confirm in the PR. All 14 other languages below
are drafts written by Claude by hand: not approved, not read by a native speaker.** No translation service or API was
called, and no language falls back to English.

How the drafts were made: each reuses its pack's own Workshop words (`ws.heading` for the Workshop, `ws.remove` for
Remove, `ws.applyBookTitle` / `ws.applyChapterTitle` for book title and chapter, `ws.inserted` for inserted) and
History's words as `everych.undonePart` says them (snapshot, History), and each language's own quotation marks
around a chapter's name (« » with spaces in French, „ “ in German, „ ” in Polish, ‘ ’ in Dutch, 「」 in Japanese).
Numbered 35: sections 1 to 34 are taken.

### `wsremove.removeFrom`

- **en** (source, Claude's): Remove from “{chapter}”
- **es** Español: `Quitar de «{chapter}»`
- **fr** Français: `Retirer de « {chapter} »`
- **de** Deutsch: `Aus „{chapter}“ entfernen`
- **it** Italiano: `Rimuovi da «{chapter}»`
- **pt** Português: `Remover de «{chapter}»`
- **nl** Nederlands: `Verwijderen uit ‘{chapter}’`
- **pl** Polski: `Usuń z „{chapter}”`
- **ru** Русский: `Удалить из главы «{chapter}»`
- **tr** Türkçe: `“{chapter}” bölümünden kaldır`
- **ar** العربية: `إزالة من «{chapter}»`
- **hi** हिन्दी: `“{chapter}” से निकालें`
- **mr** मराठी: `“{chapter}” मधून काढा`
- **ja** 日本語: `「{chapter}」から削除`
- **zh-Hans** 简体中文: `从“{chapter}”移除`

### `wsremove.changed`

- **en** (source, Claude's): In “{chapter}” it has changed since it was inserted: remove it by hand if you want it gone.
- **es** Español: `En «{chapter}» ha cambiado desde que se insertó: quítalo a mano si quieres que desaparezca.`
- **fr** Français: `Dans « {chapter} », il a changé depuis son insertion : retirez-le à la main si vous voulez qu’il disparaisse.`
- **de** Deutsch: `In „{chapter}“ hat es sich seit dem Einfügen geändert: Entfernen Sie es von Hand, wenn es weg soll.`
- **it** Italiano: `In «{chapter}» è cambiato da quando è stato inserito: rimuovilo a mano se vuoi che sparisca.`
- **pt** Português: `Em «{chapter}» mudou desde que foi inserido: remova-o à mão se quiser que desapareça.`
- **nl** Nederlands: `In ‘{chapter}’ is het veranderd sinds het werd ingevoegd: verwijder het zelf als het weg moet.`
- **pl** Polski: `W „{chapter}” zmieniło się od wstawienia: usuń to ręcznie, jeśli ma zniknąć.`
- **ru** Русский: `В главе «{chapter}» это изменилось после вставки: удалите вручную, если хотите убрать.`
- **tr** Türkçe: `“{chapter}” bölümünde eklendikten sonra değişti: kaldırmak istiyorsanız elle kaldırın.`
- **ar** العربية: `تغيّر في «{chapter}» منذ إدراجه: أزله يدويًا إن أردت حذفه.`
- **hi** हिन्दी: `“{chapter}” में यह जोड़े जाने के बाद बदल गया है: हटाना हो तो ख़ुद हाथ से हटाएँ।`
- **mr** मराठी: `“{chapter}” मध्ये हे घातल्यानंतर बदलले आहे: काढायचे असल्यास स्वतः हाताने काढा.`
- **ja** 日本語: `「{chapter}」では挿入後に変更されています。消したい場合は手で削除してください。`
- **zh-Hans** 简体中文: `“{chapter}”中的内容在插入后已被改动：如需去掉，请手动删除。`

### `wsremove.many`

- **en** (source, Claude's): In “{chapter}” it is there more than once, and Beuk can't tell which one it inserted: remove it by hand if you want it gone.
- **es** Español: `En «{chapter}» aparece más de una vez y Beuk no puede saber cuál insertó: quítalo a mano si quieres que desaparezca.`
- **fr** Français: `Dans « {chapter} », il figure plus d’une fois et Beuk ne peut pas savoir lequel il a inséré : retirez-le à la main si vous voulez qu’il disparaisse.`
- **de** Deutsch: `In „{chapter}“ steht es mehr als einmal, und Beuk kann nicht erkennen, welches es eingefügt hat: Entfernen Sie es von Hand, wenn es weg soll.`
- **it** Italiano: `In «{chapter}» compare più di una volta e Beuk non può sapere quale ha inserito: rimuovilo a mano se vuoi che sparisca.`
- **pt** Português: `Em «{chapter}» aparece mais de uma vez e o Beuk não consegue saber qual inseriu: remova-o à mão se quiser que desapareça.`
- **nl** Nederlands: `In ‘{chapter}’ staat het meer dan eens en Beuk kan niet zien welk het heeft ingevoegd: verwijder het zelf als het weg moet.`
- **pl** Polski: `W „{chapter}” występuje więcej niż raz i Beuk nie wie, który fragment wstawił: usuń go ręcznie, jeśli ma zniknąć.`
- **ru** Русский: `В главе «{chapter}» это встречается больше одного раза, и Beuk не может определить, что именно вставил он: удалите вручную, если хотите убрать.`
- **tr** Türkçe: `“{chapter}” bölümünde birden fazla kez geçiyor ve Beuk hangisini kendisinin eklediğini bilemiyor: kaldırmak istiyorsanız elle kaldırın.`
- **ar** العربية: `يتكرر في «{chapter}» أكثر من مرة، ولا يستطيع Beuk معرفة أيّها أدرجه: أزله يدويًا إن أردت حذفه.`
- **hi** हिन्दी: `“{chapter}” में यह एक से ज़्यादा बार है, और Beuk नहीं बता सकता कि उसने कौन-सा जोड़ा था: हटाना हो तो ख़ुद हाथ से हटाएँ।`
- **mr** मराठी: `“{chapter}” मध्ये हे एकापेक्षा जास्त वेळा आहे, आणि Beuk ने त्यातले कोणते घातले ते सांगता येत नाही: काढायचे असल्यास स्वतः हाताने काढा.`
- **ja** 日本語: `「{chapter}」には同じものが複数あり、Beuk がどれを挿入したか判別できません。消したい場合は手で削除してください。`
- **zh-Hans** 简体中文: `“{chapter}”中出现了不止一次，Beuk 无法分辨哪一处是它插入的：如需去掉，请手动删除。`

### `wsremove.notArrived`

- **en** (source, Claude's): “{chapter}”: its text hasn't arrived in this tab yet.
- **es** Español: `«{chapter}»: su texto aún no ha llegado a esta pestaña.`
- **fr** Français: `« {chapter} » : son texte n’est pas encore arrivé dans cet onglet.`
- **de** Deutsch: `„{chapter}“: Der Text ist in diesem Tab noch nicht angekommen.`
- **it** Italiano: `«{chapter}»: il testo non è ancora arrivato in questa scheda.`
- **pt** Português: `«{chapter}»: o texto ainda não chegou a este separador.`
- **nl** Nederlands: `‘{chapter}’: de tekst is nog niet in dit tabblad aangekomen.`
- **pl** Polski: `„{chapter}”: tekst nie dotarł jeszcze do tej karty.`
- **ru** Русский: `«{chapter}»: текст этой главы ещё не пришёл в эту вкладку.`
- **tr** Türkçe: `“{chapter}”: metni bu sekmeye henüz gelmedi.`
- **ar** العربية: `«{chapter}»: لم يصل نصه إلى هذا التبويب بعد.`
- **hi** हिन्दी: `“{chapter}”: इसका पाठ अभी इस टैब में नहीं पहुँचा है।`
- **mr** मराठी: `“{chapter}”: याचा मजकूर अजून या टॅबमध्ये आलेला नाही.`
- **ja** 日本語: `「{chapter}」：本文がまだこのタブに届いていません。`
- **zh-Hans** 简体中文: `“{chapter}”：正文还没有到达这个标签页。`

### `wsremove.restoreTitle`

- **en** (source, Claude's): Restore previous title
- **es** Español: `Restaurar el título anterior`
- **fr** Français: `Rétablir le titre précédent`
- **de** Deutsch: `Vorherigen Titel wiederherstellen`
- **it** Italiano: `Ripristina il titolo precedente`
- **pt** Português: `Repor o título anterior`
- **nl** Nederlands: `Vorige titel terugzetten`
- **pl** Polski: `Przywróć poprzedni tytuł`
- **ru** Русский: `Вернуть прежнее название`
- **tr** Türkçe: `Önceki başlığı geri getir`
- **ar** العربية: `استعادة العنوان السابق`
- **hi** हिन्दी: `पिछला शीर्षक वापस लाएँ`
- **mr** मराठी: `आधीचे शीर्षक परत आणा`
- **ja** 日本語: `前のタイトルに戻す`
- **zh-Hans** 简体中文: `恢复之前的标题`

### `wsremove.restoreBookTitle`

- **en** (source, Claude's): Restore previous book title
- **es** Español: `Restaurar el título anterior del libro`
- **fr** Français: `Rétablir le titre précédent du livre`
- **de** Deutsch: `Vorherigen Buchtitel wiederherstellen`
- **it** Italiano: `Ripristina il titolo precedente del libro`
- **pt** Português: `Repor o título anterior do livro`
- **nl** Nederlands: `Vorige boektitel terugzetten`
- **pl** Polski: `Przywróć poprzedni tytuł książki`
- **ru** Русский: `Вернуть прежнее название книги`
- **tr** Türkçe: `Önceki kitap adını geri getir`
- **ar** العربية: `استعادة عنوان الكتاب السابق`
- **hi** हिन्दी: `पिछला पुस्तक शीर्षक वापस लाएँ`
- **mr** मराठी: `पुस्तकाचे आधीचे शीर्षक परत आणा`
- **ja** 日本語: `前の本のタイトルに戻す`
- **zh-Hans** 简体中文: `恢复之前的本书标题`

### `wsremove.removeAsk`

- **en** (source, Claude's): Remove from “{chapter}”?
- **es** Español: `¿Quitar de «{chapter}»?`
- **fr** Français: `Retirer de « {chapter} » ?`
- **de** Deutsch: `Aus „{chapter}“ entfernen?`
- **it** Italiano: `Rimuovere da «{chapter}»?`
- **pt** Português: `Remover de «{chapter}»?`
- **nl** Nederlands: `Verwijderen uit ‘{chapter}’?`
- **pl** Polski: `Usunąć z „{chapter}”?`
- **ru** Русский: `Удалить из главы «{chapter}»?`
- **tr** Türkçe: `“{chapter}” bölümünden kaldırılsın mı?`
- **ar** العربية: `إزالة من «{chapter}»؟`
- **hi** हिन्दी: `“{chapter}” से निकालें?`
- **mr** मराठी: `“{chapter}” मधून काढायचे?`
- **ja** 日本語: `「{chapter}」から削除しますか？`
- **zh-Hans** 简体中文: `从“{chapter}”移除？`

### `wsremove.removeScope`

- **en** (source, Claude's): Only this block comes out, exactly as it was inserted. Nothing else in the chapter changes.
- **es** Español: `Solo sale este bloque, tal como se insertó. Nada más cambia en el capítulo.`
- **fr** Français: `Seul ce bloc est retiré, exactement tel qu’il a été inséré. Rien d’autre ne change dans le chapitre.`
- **de** Deutsch: `Nur dieser Block wird entfernt, genau so, wie er eingefügt wurde. Sonst ändert sich nichts im Kapitel.`
- **it** Italiano: `Esce solo questo blocco, esattamente come è stato inserito. Nient’altro cambia nel capitolo.`
- **pt** Português: `Sai apenas este bloco, exatamente como foi inserido. Nada mais muda no capítulo.`
- **nl** Nederlands: `Alleen dit blok gaat eruit, precies zoals het werd ingevoegd. Verder verandert er niets in het hoofdstuk.`
- **pl** Polski: `Usunięty zostanie tylko ten blok, dokładnie w takiej postaci, w jakiej go wstawiono. Nic więcej w rozdziale się nie zmieni.`
- **ru** Русский: `Удаляется только этот блок, точно в том виде, в каком он был вставлен. Больше в главе ничего не меняется.`
- **tr** Türkçe: `Yalnızca bu blok, eklendiği haliyle çıkarılır. Bölümde başka hiçbir şey değişmez.`
- **ar** العربية: `تُزال هذه الكتلة وحدها، كما أُدرجت تمامًا. لا يتغيّر شيء آخر في الفصل.`
- **hi** हिन्दी: `सिर्फ़ यही हिस्सा निकलेगा, ठीक वैसा ही जैसा जोड़ा गया था। अध्याय में और कुछ नहीं बदलेगा।`
- **mr** मराठी: `फक्त हाच भाग निघेल, अगदी जसा घातला होता तसाच. प्रकरणात बाकी काहीही बदलणार नाही.`
- **ja** 日本語: `挿入されたとおりのこのブロックだけを取り除きます。章のほかの部分は変わりません。`
- **zh-Hans** 简体中文: `只移除这一段，与插入时完全相同。章节中的其他内容不会改变。`

### `wsremove.restoreAsk`

- **en** (source, Claude's): Restore the chapter's previous title?
- **es** Español: `¿Restaurar el título anterior del capítulo?`
- **fr** Français: `Rétablir le titre précédent du chapitre ?`
- **de** Deutsch: `Vorherigen Kapiteltitel wiederherstellen?`
- **it** Italiano: `Ripristinare il titolo precedente del capitolo?`
- **pt** Português: `Repor o título anterior do capítulo?`
- **nl** Nederlands: `De vorige titel van het hoofdstuk terugzetten?`
- **pl** Polski: `Przywrócić poprzedni tytuł rozdziału?`
- **ru** Русский: `Вернуть прежнее название главы?`
- **tr** Türkçe: `Bölümün önceki başlığı geri getirilsin mi?`
- **ar** العربية: `استعادة العنوان السابق للفصل؟`
- **hi** हिन्दी: `अध्याय का पिछला शीर्षक वापस लाएँ?`
- **mr** मराठी: `प्रकरणाचे आधीचे शीर्षक परत आणायचे?`
- **ja** 日本語: `章の前のタイトルに戻しますか？`
- **zh-Hans** 简体中文: `恢复该章节之前的标题？`

### `wsremove.restoreBookAsk`

- **en** (source, Claude's): Restore the book's previous title?
- **es** Español: `¿Restaurar el título anterior del libro?`
- **fr** Français: `Rétablir le titre précédent du livre ?`
- **de** Deutsch: `Vorherigen Buchtitel wiederherstellen?`
- **it** Italiano: `Ripristinare il titolo precedente del libro?`
- **pt** Português: `Repor o título anterior do livro?`
- **nl** Nederlands: `De vorige boektitel terugzetten?`
- **pl** Polski: `Przywrócić poprzedni tytuł książki?`
- **ru** Русский: `Вернуть прежнее название книги?`
- **tr** Türkçe: `Kitabın önceki adı geri getirilsin mi?`
- **ar** العربية: `استعادة العنوان السابق للكتاب؟`
- **hi** हिन्दी: `किताब का पिछला शीर्षक वापस लाएँ?`
- **mr** मराठी: `पुस्तकाचे आधीचे शीर्षक परत आणायचे?`
- **ja** 日本語: `本の前のタイトルに戻しますか？`
- **zh-Hans** 简体中文: `恢复本书之前的标题？`

### `wsremove.isNow`

- **en** (source, Claude's): Now: {value}
- **es** Español: `Ahora: {value}`
- **fr** Français: `Actuellement : {value}`
- **de** Deutsch: `Jetzt: {value}`
- **it** Italiano: `Ora: {value}`
- **pt** Português: `Agora: {value}`
- **nl** Nederlands: `Nu: {value}`
- **pl** Polski: `Teraz: {value}`
- **ru** Русский: `Сейчас: {value}`
- **tr** Türkçe: `Şu an: {value}`
- **ar** العربية: `الآن: {value}`
- **hi** हिन्दी: `अभी: {value}`
- **mr** मराठी: `सध्या: {value}`
- **ja** 日本語: `現在：{value}`
- **zh-Hans** 简体中文: `现在：{value}`

### `wsremove.goesBack`

- **en** (source, Claude's): Back to: {value}
- **es** Español: `Vuelve a: {value}`
- **fr** Français: `Redevient : {value}`
- **de** Deutsch: `Zurück zu: {value}`
- **it** Italiano: `Torna a: {value}`
- **pt** Português: `Volta a: {value}`
- **nl** Nederlands: `Terug naar: {value}`
- **pl** Polski: `Wraca do: {value}`
- **ru** Русский: `Станет: {value}`
- **tr** Türkçe: `Geri döner: {value}`
- **ar** العربية: `يعود إلى: {value}`
- **hi** हिन्दी: `वापस: {value}`
- **mr** मराठी: `परत: {value}`
- **ja** 日本語: `戻した後：{value}`
- **zh-Hans** 简体中文: `恢复为：{value}`

### `wsremove.none`

- **en** (source, Claude's): (none)
- **es** Español: `(ninguno)`
- **fr** Français: `(aucun)`
- **de** Deutsch: `(keiner)`
- **it** Italiano: `(nessuno)`
- **pt** Português: `(nenhum)`
- **nl** Nederlands: `(geen)`
- **pl** Polski: `(brak)`
- **ru** Русский: `(нет)`
- **tr** Türkçe: `(yok)`
- **ar** العربية: `(لا شيء)`
- **hi** हिन्दी: `(कोई नहीं)`
- **mr** मराठी: `(काहीही नाही)`
- **ja** 日本語: `（なし）`
- **zh-Hans** 简体中文: `（无）`

### `wsremove.restore`

- **en** (source, Claude's): Restore
- **es** Español: `Restaurar`
- **fr** Français: `Rétablir`
- **de** Deutsch: `Wiederherstellen`
- **it** Italiano: `Ripristina`
- **pt** Português: `Repor`
- **nl** Nederlands: `Terugzetten`
- **pl** Polski: `Przywróć`
- **ru** Русский: `Вернуть`
- **tr** Türkçe: `Geri getir`
- **ar** العربية: `استعادة`
- **hi** हिन्दी: `वापस लाएँ`
- **mr** मराठी: `परत आणा`
- **ja** 日本語: `戻す`
- **zh-Hans** 简体中文: `恢复`

### `wsremove.removed`

- **en** (source, Claude's): Removed from “{chapter}”
- **es** Español: `Quitado de «{chapter}»`
- **fr** Français: `Retiré de « {chapter} »`
- **de** Deutsch: `Aus „{chapter}“ entfernt`
- **it** Italiano: `Rimosso da «{chapter}»`
- **pt** Português: `Removido de «{chapter}»`
- **nl** Nederlands: `Verwijderd uit ‘{chapter}’`
- **pl** Polski: `Usunięto z „{chapter}”`
- **ru** Русский: `Удалено из главы «{chapter}»`
- **tr** Türkçe: `“{chapter}” bölümünden kaldırıldı`
- **ar** العربية: `أُزيل من «{chapter}»`
- **hi** हिन्दी: `“{chapter}” से निकाल दिया गया`
- **mr** मराठी: `“{chapter}” मधून काढले`
- **ja** 日本語: `「{chapter}」から削除しました`
- **zh-Hans** 简体中文: `已从“{chapter}”移除`

### `wsremove.restored`

- **en** (source, Claude's): Previous title restored
- **es** Español: `Título anterior restaurado`
- **fr** Français: `Titre précédent rétabli`
- **de** Deutsch: `Vorheriger Titel wiederhergestellt`
- **it** Italiano: `Titolo precedente ripristinato`
- **pt** Português: `Título anterior reposto`
- **nl** Nederlands: `Vorige titel teruggezet`
- **pl** Polski: `Przywrócono poprzedni tytuł`
- **ru** Русский: `Прежнее название возвращено`
- **tr** Türkçe: `Önceki başlık geri getirildi`
- **ar** العربية: `استُعيد العنوان السابق`
- **hi** हिन्दी: `पिछला शीर्षक वापस आ गया`
- **mr** मराठी: `आधीचे शीर्षक परत आले`
- **ja** 日本語: `前のタイトルに戻しました`
- **zh-Hans** 简体中文: `已恢复之前的标题`

### `wsremove.restoredBook`

- **en** (source, Claude's): Previous book title restored
- **es** Español: `Título anterior del libro restaurado`
- **fr** Français: `Titre précédent du livre rétabli`
- **de** Deutsch: `Vorheriger Buchtitel wiederhergestellt`
- **it** Italiano: `Titolo precedente del libro ripristinato`
- **pt** Português: `Título anterior do livro reposto`
- **nl** Nederlands: `Vorige boektitel teruggezet`
- **pl** Polski: `Przywrócono poprzedni tytuł książki`
- **ru** Русский: `Прежнее название книги возвращено`
- **tr** Türkçe: `Önceki kitap adı geri getirildi`
- **ar** العربية: `استُعيد عنوان الكتاب السابق`
- **hi** हिन्दी: `पिछला पुस्तक शीर्षक वापस आ गया`
- **mr** मराठी: `पुस्तकाचे आधीचे शीर्षक परत आले`
- **ja** 日本語: `前の本のタイトルに戻しました`
- **zh-Hans** 简体中文: `已恢复之前的本书标题`

### `wsremove.undoChanged`

- **en** (source, Claude's): The book changed after that, so nothing was put back. The snapshot “{snap}” in History still holds the book as it was before.
- **es** Español: `El libro cambió después, así que no se ha devuelto nada. La instantánea «{snap}» del Historial conserva el libro tal como estaba antes.`
- **fr** Français: `Le livre a changé depuis ; rien n’a donc été remis. L’instantané « {snap} » de l’Historique garde le livre tel qu’il était avant.`
- **de** Deutsch: `Das Buch hat sich danach geändert, daher wurde nichts zurückgesetzt. Der Schnappschuss „{snap}“ im Verlauf enthält das Buch, wie es vorher war.`
- **it** Italiano: `Il libro è cambiato dopo, quindi non è stato rimesso nulla. L’istantanea «{snap}» nella Cronologia conserva il libro com’era prima.`
- **pt** Português: `O livro mudou depois disso, por isso nada foi reposto. O instantâneo «{snap}» no Histórico guarda o livro como estava antes.`
- **nl** Nederlands: `Het boek is daarna gewijzigd, dus er is niets teruggezet. De momentopname ‘{snap}’ in Geschiedenis bewaart het boek zoals het eerder was.`
- **pl** Polski: `Książka zmieniła się potem, więc nic nie przywrócono. Migawka „{snap}” w Historii przechowuje książkę w poprzednim stanie.`
- **ru** Русский: `После этого книга изменилась, поэтому ничего не возвращено. Снимок «{snap}» в Истории хранит книгу в прежнем виде.`
- **tr** Türkçe: `Kitap bundan sonra değişti, bu yüzden hiçbir şey geri konmadı. Geçmiş’teki “{snap}” anlık görüntüsü kitabın önceki halini saklıyor.`
- **ar** العربية: `تغيّر الكتاب بعد ذلك، لذا لم يُعَد شيء. ما زالت اللقطة «{snap}» في السجلّ تحفظ الكتاب كما كان من قبل.`
- **hi** हिन्दी: `उसके बाद किताब बदल गई, इसलिए कुछ भी वापस नहीं रखा गया। इतिहास में स्नैपशॉट “{snap}” में किताब पहले जैसी है।`
- **mr** मराठी: `त्यानंतर पुस्तक बदलले, म्हणून काहीही परत ठेवले नाही. इतिहासातील “{snap}” या स्नॅपशॉटमध्ये पुस्तक आधी होते तसे आहे.`
- **ja** 日本語: `その後に本が変わったため、何も元に戻していません。履歴のスナップショット「{snap}」に以前の本が残っています。`
- **zh-Hans** 简体中文: `此后书有了改动，所以没有放回任何内容。历史记录中的快照“{snap}”仍保存着之前的书。`

### `wsremove.stale`

- **en** (source, Claude's): The book changed in the meantime, so nothing was changed.
- **es** Español: `El libro cambió mientras tanto, así que no se ha cambiado nada.`
- **fr** Français: `Le livre a changé entre-temps ; rien n’a donc été modifié.`
- **de** Deutsch: `Das Buch hat sich inzwischen geändert, daher wurde nichts geändert.`
- **it** Italiano: `Nel frattempo il libro è cambiato, quindi non è stato modificato nulla.`
- **pt** Português: `Entretanto o livro mudou, por isso nada foi alterado.`
- **nl** Nederlands: `Het boek is intussen gewijzigd, dus er is niets veranderd.`
- **pl** Polski: `Książka w międzyczasie się zmieniła, więc nic nie zostało zmienione.`
- **ru** Русский: `Книга за это время изменилась, поэтому ничего не изменено.`
- **tr** Türkçe: `Bu arada kitap değişti, bu yüzden hiçbir şey değiştirilmedi.`
- **ar** العربية: `تغيّر الكتاب في الأثناء، لذا لم يُغيَّر شيء.`
- **hi** हिन्दी: `इस बीच किताब बदल गई, इसलिए कुछ नहीं बदला गया।`
- **mr** मराठी: `दरम्यान पुस्तक बदलले, म्हणून काहीही बदलले नाही.`
- **ja** 日本語: `その間に本が変わったため、何も変更していません。`
- **zh-Hans** 简体中文: `这期间书有了改动，所以没有做任何更改。`

### `history.auto.wstakeback`

- **en** (source, Claude's): Before taking back a Workshop change
- **es** Español: `Antes de deshacer un cambio del Taller`
- **fr** Français: `Avant d’annuler un changement de l’Atelier`
- **de** Deutsch: `Vor dem Zurücknehmen einer Änderung aus der Werkstatt`
- **it** Italiano: `Prima di annullare una modifica della Bottega`
- **pt** Português: `Antes de desfazer uma alteração da Oficina`
- **nl** Nederlands: `Vóór het terugdraaien van een wijziging uit de Werkplaats`
- **pl** Polski: `Przed cofnięciem zmiany z Warsztatu`
- **ru** Русский: `Перед отменой изменения из Мастерской`
- **tr** Türkçe: `Atölyeden gelen bir değişiklik geri alınmadan önce`
- **ar** العربية: `قبل التراجع عن تغيير من الورشة`
- **hi** हिन्दी: `कार्यशाला का कोई बदलाव वापस लेने से पहले`
- **mr** मराठी: `कार्यशाळेतून झालेला बदल मागे घेण्यापूर्वी`
- **ja** 日本語: `工房での変更を取り消す前`
- **zh-Hans** 简体中文: `撤回工坊所做更改之前`
