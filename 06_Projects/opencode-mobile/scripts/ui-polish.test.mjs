import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => readFileSync(join(root, file), "utf8");

test("pane switcher labels live inside the button, with no duplicate badge", () => {
  const source = read("src/components/cockpit/CockpitView.tsx");
  const switcher = source.match(/testID="pane-switcher"[\s\S]*?<\/View>\n\s*\)\}/);
  assert.ok(switcher, "pane switcher not found");
  assert.match(switcher[0], /t\(`cockpit\.panes\.\$\{pane\}`\)/);
  assert.ok(!switcher[0].includes("<Badge"), "pane switcher must not repeat the label as a badge");
  assert.ok(!switcher[0].includes("<PaneHeader"), "pane switcher must not nest a PaneHeader");
});

test("telemetry pills identify the cluster node", () => {
  const source = read("src/components/cockpit/TelemetryStrip.tsx");
  assert.match(source, /\{sample\.id\}/);
});

test("graph flow particles run in both modes, not only on selection", () => {
  const source = read("src/components/cockpit/GraphCanvas.tsx");
  const flow = source.match(/const flowEdges = useMemo\(\(\) => \{[\s\S]*?\}, \[[^\]]*\]\)/);
  assert.ok(flow, "flowEdges not found");
  assert.ok(!flow[0].includes('style.mode !== "2d"'), "flow must not be 2D-only");
  assert.ok(!flow[0].includes("selectedIndex === undefined) return []"), "flow must also run with nothing selected");
  assert.match(source, /requestAnimationFrame\(tick\)/);
});

test("3D clusters above the node budget instead of capping", () => {
  const screen = read("src/components/cockpit/GraphScreen.tsx");
  assert.match(screen, /clusterGraph\(graph, MAX_3D_NODES\)/);
  assert.match(screen, /style\.mode === "3d" \? clustered\.graph : graph/);
  assert.match(screen, /cockpit\.graph\.clustered/);
});

test("the file tree opens fully collapsed", () => {
  const leaf = read("src/components/cockpit/FilesLeaf.tsx");
  assert.match(leaf, /const \[expanded, setExpanded\] = useState<Set<string>>\(\(\) => new Set\(\)\)/);
  assert.match(leaf, /visibleFileEntries\(entries, expanded\)/);
  const lib = read("src/lib/cockpit/files.ts");
  assert.match(lib, /expanded: ReadonlySet<string>/);
});

test("collapsed transcript blocks preview their content in a marquee", () => {
  for (const [file, needle] of [
    ["src/components/chat/ToolCallCard.tsx", "tool-preview"],
    ["src/components/chat/ReasoningBlock.tsx", "reasoning-preview"],
  ]) {
    const source = read(file);
    assert.match(source, /MarqueeText/, `${file} must use MarqueeText`);
    assert.ok(source.includes(needle), `${file} lost ${needle}`);
  }
});

test("the assistant header summary stays static next to the model tag", () => {
  const source = read("src/components/chat/MessageBubble.tsx");
  const header = source.match(/s\.summaryWrap[\s\S]*?<\/View>/);
  assert.ok(header, "summary header not found");
  assert.match(header[0], /numberOfLines=\{1\}/);
  assert.ok(!header[0].includes("<MarqueeText"), "header summary must not scroll");
});

test("the embedded composer drops the duplicate bottom inset and shrinks the nav strip", () => {
  const source = read("src/components/cockpit/OpenCodePane.tsx");
  assert.match(source, /const composerBottomInset = embedded \? 6 : Math\.max\(6, insets\.bottom\)/);
  assert.match(source, /paddingBottom: composerBottomInset/);
  assert.match(source, /minHeight: 30,/);
});

test("a working spinner sits next to the agent chip", () => {
  const source = read("src/components/cockpit/OpenCodePane.tsx");
  assert.match(source, /testID="ai-working"/);
  const chip = source.match(/cycleAgent\(\)[\s\S]*?model-chip/);
  assert.ok(chip, "agent chip block not found");
  assert.ok(chip[0].includes("ai-working"), "spinner must follow the agent chip");
});

test("conversation mode starts from an unknown status", () => {
  const lib = read("src/lib/conversation-mode.ts");
  assert.match(lib, /sessionStatus === "idle" \|\| gate\.sessionStatus === undefined \? "listen" : "none"/);
  const pane = read("src/components/cockpit/OpenCodePane.tsx");
  assert.match(pane, /conversationMode: next, voiceEnabled: next \|\| undefined/);
  const settings = read("app/(tabs)/settings.tsx");
  assert.match(settings, /conversationMode: value, voiceEnabled: value \|\| undefined/);
});
