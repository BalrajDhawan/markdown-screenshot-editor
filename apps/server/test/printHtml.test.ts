import { describe, expect, it } from 'vitest';
import { buildPrintHtml, cssString } from '../src/export/printHtml.js';

function render(markdown: string, title = 'T') {
  return buildPrintHtml(
    {
      documentId: 'd',
      title,
      revision: 1,
      updatedAt: '2026-01-01T00:00:00.000Z',
      markdown,
      images: {},
    },
    { mode: 'print', imageUrl: () => '', stylesheetUrl: '/print.css' },
  ).html;
}

describe('print HTML', () => {
  it('keeps a hostile title inside the CSS string', () => {
    const escaped = cssString('Q3</style><script>alert(1)</script> "x" \\ y');
    expect(escaped).not.toMatch(/[<>]/);
    expect(escaped).toContain('\\"x\\"');
    const html = render('# Body\n', 'T</style><script>alert(1)</script>');
    expect(html).not.toMatch(/<script/i);
  });

  it('blocks scripts and shows raw HTML as text, as the editor does', () => {
    const html = render('Hello <script>alert(2)</script>\n\n<div>block html</div>\n');
    expect(html).toContain("script-src 'none'");
    expect(html).not.toMatch(/<script/i);
    expect(html).toContain('&#x3C;script>alert(2)&#x3C;/script>');
    expect(html).toContain('&#x3C;div>block html&#x3C;/div>');
  });

  it('keeps web, mail and in-document links; other targets become plain text', () => {
    const html = render(
      '[web](https://example.com) [mail](mailto:a@b.c) [anchor](#step-1) [bad](javascript:alert(1)) [rel](./x.md) [root](/api/x)\n\n## Step 1\n',
    );
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain('href="mailto:a@b.c"');
    expect(html).toContain('href="#step-1"');
    expect(html).not.toContain('javascript:');
    expect(html).not.toMatch(/href="(\.\/x\.md|\/api\/x)"/);
    expect(html).not.toMatch(/<a(?![^>]*href)/);
  });

  it('gives headings unique, GitHub-style ids', () => {
    const html = render(
      '# Setting Up SAML 2.0 SSO & Roles\n\n## Step 1: Configure\n\n## Step 1: Configure\n',
    );
    expect(html).toContain('id="setting-up-saml-20-sso--roles"');
    expect(html).toContain('id="step-1-configure"');
    expect(html).toContain('id="step-1-configure-1"');
  });
});
