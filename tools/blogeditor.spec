Scope: founders-only local tool in tools/blog/desk/; never deploys, never writes outside content/blog/en and the test file.
Block map: the 18 blocks, each with its exact markup, one block per line.
Article rules: the five from the tests above, enforced on save.
Drafts: _draft-<slug> folders; import makes a copy.
Publish: rename to the dated folder, update the slug list in the test, run the content check, blog tests and Beuk editor, open a blog/<slug> branch and pull request.
Preview and PDF: the real renderer and blog.css; PDF by headless print, for validation only.
Acceptance: import a live post, change nothing, get a byte-identical post.html.
Out of v1: code blocks, picture pairs, restyle.
