import { describe, expect, it } from 'vitest';
import { allMobileReachableTools, MOBILE_TAB_TOOLS, tabForTool } from './mobileToolGroups';
import { TOOL_LABELS, type ToolId } from '../../editor/tools';

const ALL_TOOLS = Object.keys(TOOL_LABELS) as ToolId[];

describe('mobileToolGroups', () => {
  it('maps every non-view tool to a mobile tab', () => {
    const hidden: ToolId[] = ['pan', 'zoom'];
    const covered = new Set<ToolId>([
      ...MOBILE_TAB_TOOLS.select,
      ...MOBILE_TAB_TOOLS.paint,
      ...MOBILE_TAB_TOOLS.shape,
      'crop',
      ...hidden,
    ]);
    for (const tool of ALL_TOOLS) {
      expect(covered.has(tool), `missing mobile mapping for ${tool}`).toBe(true);
    }
  });

  it('allMobileReachableTools includes crop and paint tools', () => {
    const reachable = allMobileReachableTools();
    expect(reachable).toContain('crop');
    expect(reachable).toContain('brush');
    expect(reachable).not.toContain('pan');
    expect(reachable).not.toContain('zoom');
  });

  it('tabForTool returns image for crop', () => {
    expect(tabForTool('crop')).toBe('image');
    expect(tabForTool('brush')).toBe('paint');
  });
});
