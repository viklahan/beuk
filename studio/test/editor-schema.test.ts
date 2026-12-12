// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { getAttributesFromExtensions, getSchema } from '@tiptap/core';
import { DOMParser as PMDOMParser, DOMSerializer, type Schema } from '@tiptap/pm/model';
import { bookSchema } from '@book/editor/index.js';
import { bookExtensions } from '../src/editor/schema';

/* Constraint 1: the TipTap editor's schema is bookSchema, exactly — the
   same node and mark names, attribute names and defaults, content
   expressions, groups, whitespace, code, atom and inclusive. */

const editorSchema: Schema = getSchema(bookExtensions());

const attrsOf = (spec: { attrs?: Record<string, { default?: unknown }> | null }) =>
  Object.fromEntries(Object.entries(spec.attrs ?? {}).map(([k, a]) => [k, Object.hasOwn(a, 'default') ? { default: a.default } : {}]));

describe('the editor schema is bookSchema', () => {
  it('the same nodes, in the same order, with the same spec fields and attributes', () => {
    expect(Object.keys(editorSchema.nodes)).toEqual(Object.keys(bookSchema.nodes));
    for (const name of Object.keys(bookSchema.nodes)) {
      const a = bookSchema.nodes[name]!, b = editorSchema.nodes[name]!;
      for (const f of ['content', 'group', 'marks', 'whitespace', 'code', 'atom', 'inline'] as const) {
        expect(b.spec[f], `${name}.${f}`).toEqual(a.spec[f]);
      }
      expect(attrsOf(b.spec), `${name} attrs`).toEqual(attrsOf(a.spec));
      // what ProseMirror derives from them
      expect(b.isTextblock, `${name} isTextblock`).toBe(a.isTextblock);
      expect(b.isAtom, `${name} isAtom`).toBe(a.isAtom);
      expect(b.spec.code ?? false, `${name} code`).toBe(a.spec.code ?? false);
      expect(b.whitespace, `${name} whitespace`).toBe(a.whitespace);
      expect(b.contentMatch.defaultType?.name, `${name} default child`).toBe(a.contentMatch.defaultType?.name);
    }
    expect(editorSchema.topNodeType.name).toBe('doc');
  });

  it('the same marks: em and strong (never italic/bold), link, footnoteRef, rawInline, with the same attrs, inclusive and excludes', () => {
    expect(Object.keys(editorSchema.marks)).toEqual(Object.keys(bookSchema.marks));
    expect(Object.keys(editorSchema.marks)).toEqual(expect.arrayContaining(['em', 'strong']));
    // StarterKit's nodes never: the book's own heading / quote / list (wave 2a) come from bookSchema, under its names
    for (const banned of ['italic', 'bold', 'hardBreak', 'blockquote', 'bulletList', 'orderedList']) {
      expect(editorSchema.nodes[banned] ?? editorSchema.marks[banned], banned).toBeUndefined();
    }
    for (const name of Object.keys(bookSchema.marks)) {
      const a = bookSchema.marks[name]!, b = editorSchema.marks[name]!;
      expect(attrsOf(b.spec), `${name} attrs`).toEqual(attrsOf(a.spec));
      expect(b.spec.inclusive, `${name} inclusive`).toBe(a.spec.inclusive);
      expect(b.excludes(b), `${name} excludes itself`).toBe(a.excludes(a));
      for (const other of Object.keys(bookSchema.marks)) {
        expect(b.excludes(editorSchema.marks[other]!), `${name} excludes ${other}`).toBe(a.excludes(bookSchema.marks[other]!));
      }
    }
  });

  it('pre and post never travel with a split (keepOnSplit: false); every other attribute does; none is written to the DOM as is', () => {
    const attrs = getAttributesFromExtensions(bookExtensions());
    expect(attrs.length).toBeGreaterThan(0);
    for (const a of attrs) {
      expect(a.attribute.keepOnSplit, `${a.type}.${a.name}`).toBe(!(a.name === 'pre' || a.name === 'post'));
      expect(a.attribute.rendered, `${a.type}.${a.name}`).toBe(false);
    }
    const blocks = Object.values(bookSchema.nodes).filter((n) => n.isBlock && n.name !== 'doc').map((n) => n.name).sort();
    // a quote's lines and a list's items are not blocks of a run: no separators of their own
    expect(attrs.filter((a) => a.name === 'pre').map((a) => a.type).sort()).toEqual(blocks.filter((n) => n !== 'quoteLine' && n !== 'listItem'));
  });

  it('a document Part B builds is valid in the editor schema, node for node', () => {
    const json = bookSchema.node('doc', null, [
      bookSchema.node('paragraph', { pre: null }, [bookSchema.text('a '), bookSchema.text('b', [bookSchema.mark('em')])]),
      bookSchema.node('container', { open: '::: center', close: ':::' }, [bookSchema.node('paragraph', null, [bookSchema.text('c')])]),
      bookSchema.node('sceneBreak', { raw: '❦' }),
      bookSchema.node('rawBlock', null, [bookSchema.text('::: verse')]),
      bookSchema.node('heading', { level: 2 }, [bookSchema.text('h')]),
      bookSchema.node('quote', null, [bookSchema.node('quoteLine', { prefix: '>' }, [bookSchema.text('q')])]),
      bookSchema.node('list', null, [bookSchema.node('listItem', { marker: '1. ' }, [bookSchema.text('i')]), bookSchema.node('listItem', { marker: '2) ' })]),
    ]).toJSON();
    const doc = editorSchema.nodeFromJSON(json);
    doc.check();
    expect(doc.toJSON()).toEqual(json);
  });

  /* BEUK:supsubs — the writer's raised, lowered and struck words: the elements the preview sets (inlineMd: <s>, and
     <sup>/<sub> classed "wmark", which the book CSS sizes and a note's own <sup> is not), each classed "wmark" in the
     editor; typed through never (inclusive: false, bookSchema's). A copy inside the editor pastes them back (the
     editor's own elements, classed "wmark"); a plain <s>, <sup> or <sub> pasted from elsewhere makes none (R5). */
  it('BEUK:supsubs — s, sup and sub draw as the preview sets them, classed "wmark", and are not typed through', () => {
    const s = editorSchema.marks.s!, sup = editorSchema.marks.sup!, sub = editorSchema.marks.sub!;
    expect(s.spec.toDOM!(s.create(), true)).toEqual(['s', { class: 'wmark' }, 0]);
    expect(sup.spec.toDOM!(sup.create(), true)).toEqual(['sup', { class: 'wmark' }, 0]);
    expect(sub.spec.toDOM!(sub.create(), true)).toEqual(['sub', { class: 'wmark' }, 0]);
    for (const m of [s, sup, sub]) expect(m.spec.inclusive, m.name).toBe(false);
  });

  it('BEUK:supsubs — cut or copied inside the editor, they paste back as themselves; from elsewhere they paste as plain text', () => {
    const { s, sup, sub } = editorSchema.marks as Record<string, NonNullable<Schema['marks'][string]>>;
    const para = editorSchema.nodes.paragraph!.create(null, [
      editorSchema.text('10'), editorSchema.text('3', [sup.create()]), editorSchema.text(' H'), editorSchema.text('2', [sub.create()]),
      editorSchema.text('O '), editorSchema.text('gone', [s.create()]),
    ]);
    const host = document.createElement('div');
    host.appendChild(DOMSerializer.fromSchema(editorSchema).serializeFragment(para.content));
    const back = PMDOMParser.fromSchema(editorSchema).parseSlice(host).content;
    const runs: [string, string[]][] = [];
    back.descendants((n) => { if (n.isText) runs.push([n.text!, n.marks.map((m) => m.type.name)]); });
    expect(runs).toEqual([['10', []], ['3', ['sup']], [' H', []], ['2', ['sub']], ['O ', []], ['gone', ['s']]]);
    const outside = document.createElement('div');
    outside.innerHTML = '10<sup>3</sup> H<sub>2</sub>O <s>gone</s> <strike>x</strike> <del>y</del>';
    const plain: string[][] = [];
    PMDOMParser.fromSchema(editorSchema).parseSlice(outside).content.descendants((n) => { if (n.isText) plain.push(n.marks.map((m) => m.type.name)); });
    expect(plain.flat()).toEqual([]);
  });
});
