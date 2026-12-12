/* BEUK_STEP_WRITER=1 runs a suite with the step writer on, =0 with it off; unset leaves STEP_WRITER's default
   (editor/stepWriter.ts). How the gate runs every suite with the writer on before the default changes. Imported only
   when set, so an ordinary run loads nothing extra. */
export {};

const want = process.env.BEUK_STEP_WRITER;
if (want === '1' || want === '0') {
  const { setStepWriterForTests } = await import('../src/editor/stepWriter');
  setStepWriterForTests(want === '1');
}
