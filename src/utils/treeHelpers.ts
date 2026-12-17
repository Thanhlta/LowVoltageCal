import {
  DistributionNode,
  MsbUnit,
  Project,
  SubstationUnit,
} from '../types/electrical';
import { branchActiveIn, computeLoadActivity, loadActiveIn } from '../engine/operatingModes';

export function findNodeById(
  root: DistributionNode,
  id: string
): DistributionNode | null {
  if (root.id === id) return root;
  for (const child of root.children) {
    const found = findNodeById(child, id);
    if (found) return found;
  }
  return null;
}

export function updateNodeById(
  root: DistributionNode,
  id: string,
  updater: (node: DistributionNode) => DistributionNode
): DistributionNode {
  if (root.id === id) {
    return updater(root);
  }
  return {
    ...root,
    children: root.children.map((child) => updateNodeById(child, id, updater)),
  };
}

export function addChildNode(
  root: DistributionNode,
  parentId: string,
  newChild: DistributionNode
): DistributionNode {
  if (root.id === parentId) {
    return {
      ...root,
      children: [...root.children, newChild],
    };
  }
  return {
    ...root,
    children: root.children.map((child) => addChildNode(child, parentId, newChild)),
  };
}

export function removeNodeById(
  root: DistributionNode,
  targetId: string
): DistributionNode {
  return {
    ...root,
    children: root.children
      .filter((child) => child.id !== targetId)
      .map((child) => removeNodeById(child, targetId)),
  };
}

export function duplicateNodeById(
  root: DistributionNode,
  targetId: string
): DistributionNode {
  const cloneWithNewIds = (node: DistributionNode): DistributionNode => {
    const suffix = Math.random().toString(36).slice(2, 6);
    return {
      ...node,
      id: `${node.id}-copy-${suffix}`,
      code: `${node.code}*`,
      name: `${node.name} (Bản sao)`,
      children: node.children.map(cloneWithNewIds),
    };
  };

  const nextChildren: DistributionNode[] = [];
  for (const child of root.children) {
    if (child.id === targetId) {
      nextChildren.push(child);
      nextChildren.push(cloneWithNewIds(child));
    } else {
      nextChildren.push(duplicateNodeById(child, targetId));
    }
  }
  return {
    ...root,
    children: nextChildren,
  };
}

export function ensureProjectSubstations(project: Project): SubstationUnit[] {
  if (project.substations && project.substations.length > 0) {
    return project.substations;
  }
  return [
    {
      id: 'sub-1',
      code: 'TBA-01',
      name: project.transformer?.name || 'Trạm biến áp TBA-01',
      transformer: project.transformer,
      msbs: [
        {
          id: project.rootMsb.id,
          rootMsb: project.rootMsb,
          capacitor: project.capacitor,
          generator: project.generator,
        },
      ],
    },
  ];
}

export function syncLegacyProjectFields(project: Project): Project {
  const subs = ensureProjectSubstations(project);
  const firstSub = subs[0];
  const firstMsb = firstSub.msbs[0];
  return {
    ...project,
    substations: subs,
    transformer: firstSub.transformer,
    capacitor: firstMsb.capacitor,
    generator: firstMsb.generator,
    rootMsb: firstMsb.rootMsb,
  };
}

export function locateNodeContext(
  substations: SubstationUnit[],
  nodeId: string
): { substation: SubstationUnit; msb: MsbUnit; node: DistributionNode } | null {
  for (const sub of substations) {
    for (const msb of sub.msbs) {
      const found = findNodeById(msb.rootMsb, nodeId);
      if (found) {
        return { substation: sub, msb, node: found };
      }
    }
  }
  return null;
}

export function findNodeInSubstations(
  substations: SubstationUnit[],
  nodeId: string
): DistributionNode | null {
  return locateNodeContext(substations, nodeId)?.node || null;
}

export function updateSubstationById(
  substations: SubstationUnit[],
  substationId: string,
  updater: (sub: SubstationUnit) => SubstationUnit
): SubstationUnit[] {
  return substations.map((sub) => (sub.id === substationId ? updater(sub) : sub));
}

export function updateMsbById(
  substations: SubstationUnit[],
  substationId: string,
  msbId: string,
  updater: (msb: MsbUnit) => MsbUnit
): SubstationUnit[] {
  return substations.map((sub) =>
    sub.id === substationId
      ? {
          ...sub,
          msbs: sub.msbs.map((m) => (m.id === msbId ? updater(m) : m)),
        }
      : sub
  );
}

export function updateNodeInSubstations(
  substations: SubstationUnit[],
  nodeId: string,
  updater: (node: DistributionNode) => DistributionNode
): SubstationUnit[] {
  return substations.map((sub) => {
    const isSingleMsb = sub.msbs.length === 1;
    let nextTransformer = sub.transformer;
    const nextMsbs = sub.msbs.map((msb) => {
      if (!findNodeById(msb.rootMsb, nodeId)) return msb;
      const nextRoot = updateNodeById(msb.rootMsb, nodeId, updater);
      if (isSingleMsb && msb.rootMsb.id === nodeId) {
        nextTransformer = {
          ...nextTransformer,
          feederCable: nextRoot.cable,
          mainBreaker: nextRoot.breaker,
        };
      }
      return {
        ...msb,
        rootMsb: nextRoot,
      };
    });
    return {
      ...sub,
      transformer: nextTransformer,
      msbs: nextMsbs,
    };
  });
}

export function addChildNodeInSubstations(
  substations: SubstationUnit[],
  parentId: string,
  newChild: DistributionNode
): SubstationUnit[] {
  return substations.map((sub) => ({
    ...sub,
    msbs: sub.msbs.map((msb) =>
      findNodeById(msb.rootMsb, parentId)
        ? { ...msb, rootMsb: addChildNode(msb.rootMsb, parentId, newChild) }
        : msb
    ),
  }));
}

export function removeNodeInSubstations(
  substations: SubstationUnit[],
  targetId: string
): SubstationUnit[] {
  return substations.map((sub) => ({
    ...sub,
    msbs: sub.msbs.map((msb) =>
      findNodeById(msb.rootMsb, targetId)
        ? { ...msb, rootMsb: removeNodeById(msb.rootMsb, targetId) }
        : msb
    ),
  }));
}

export function duplicateNodeInSubstations(
  substations: SubstationUnit[],
  targetId: string
): SubstationUnit[] {
  return substations.map((sub) => ({
    ...sub,
    msbs: sub.msbs.map((msb) =>
      findNodeById(msb.rootMsb, targetId)
        ? { ...msb, rootMsb: duplicateNodeById(msb.rootMsb, targetId) }
        : msb
    ),
  }));
}

export function reorderMsbChildInSubstations(
  substations: SubstationUnit[],
  msbId: string,
  sourceNodeId: string,
  targetNodeId: string,
  placeAfter = false
): SubstationUnit[] {
  if (sourceNodeId === targetNodeId) return substations;
  return substations.map((sub) => ({
    ...sub,
    msbs: sub.msbs.map((msb) => {
      if (msb.id !== msbId) return msb;
      const list = [...msb.rootMsb.children];
      const srcIdx = list.findIndex((c) => c.id === sourceNodeId);
      const tgtIdx = list.findIndex((c) => c.id === targetNodeId);
      if (srcIdx === -1 || tgtIdx === -1) return msb;
      const [moved] = list.splice(srcIdx, 1);
      const adjustedTgt = list.findIndex((c) => c.id === targetNodeId);
      const insertIdx = placeAfter ? adjustedTgt + 1 : adjustedTgt;
      list.splice(insertIdx, 0, moved);
      return {
        ...msb,
        rootMsb: {
          ...msb.rootMsb,
          children: list,
        },
      };
    }),
  }));
}

export function moveMsbChildStepInSubstations(
  substations: SubstationUnit[],
  msbId: string,
  nodeId: string,
  delta: -1 | 1
): SubstationUnit[] {
  return substations.map((sub) => ({
    ...sub,
    msbs: sub.msbs.map((msb) => {
      if (msb.id !== msbId) return msb;
      const list = [...msb.rootMsb.children];
      const idx = list.findIndex((c) => c.id === nodeId);
      if (idx === -1) return msb;
      const nextIdx = idx + delta;
      if (nextIdx < 0 || nextIdx >= list.length) return msb;
      const [item] = list.splice(idx, 1);
      list.splice(nextIdx, 0, item);
      return {
        ...msb,
        rootMsb: {
          ...msb.rootMsb,
          children: list,
        },
      };
    }),
  }));
}


/**
 * Tách thanh cái ưu tiên (generator.priorityBusSplit): sắp lộ ra của MSB — lộ KHÔNG ưu tiên trước
 * (phân đoạn MBA), lộ ƯU TIÊN sau (phân đoạn MPĐ). Giữ nguyên thứ tự trong từng nhóm.
 * Khi tách thêm phân đoạn PCCC (generator.fireBusSplit): không ưu tiên → PCCC → ưu tiên (sau ACB.4).
 * Trả về đúng đối tượng cũ khi không có gì thay đổi.
 */
export function arrangePriorityBusFeeders(project: Project): Project {
  const subs = project.substations;
  if (!subs) return project;
  let changed = false;
  const nextSubs = subs.map((sub) => {
    let subChanged = false;
    const msbs = sub.msbs.map((m) => {
      // MSB lấy MPĐ từ tủ SYNC dùng chung có generator.enabled = false (bộ tính tự bật) — vẫn sắp lộ
      const genOn = m.generator?.enabled || project.sharedSync?.enabled === true;
      if (!genOn || !m.generator?.priorityBusSplit) return m;
      const kids = m.rootMsb.children;
      // Cùng tiêu chí với engine (isPriorityNode): lộ chạy khi mất lưới hoặc khi cháy
      const isPrio = (n: DistributionNode) => loadActiveIn(n, 'GRID_LOSS') || loadActiveIn(n, 'FIRE');
      let ordered = [...kids.filter((n) => !isPrio(n)), ...kids.filter(isPrio)];
      if (m.generator.fireBusSplit) {
        const act = computeLoadActivity(m.rootMsb, {
          fireKeepsEssential: project.settings?.fireScenario === 'KEEP_ESSENTIAL',
        });
        const inFire = (n: DistributionNode) => branchActiveIn(n, 'FIRE', act);
        const prio = kids.filter(isPrio);
        const nonPrio = kids.filter((n) => !isPrio(n));
        const prioOnly = prio.filter((n) => !inFire(n));
        // Không có lộ không ưu tiên → gộp 1 ACB: lộ ưu tiên sang phía tủ bù (trái), lộ PCCC cạnh nguồn
        ordered =
          nonPrio.length === 0 && prioOnly.length > 0
            ? [...prioOnly, ...prio.filter(inFire)]
            : [...nonPrio, ...prio.filter(inFire), ...prioOnly];
      }
      if (ordered.every((n, i) => n === kids[i])) return m;
      subChanged = true;
      return { ...m, rootMsb: { ...m.rootMsb, children: ordered } };
    });
    if (!subChanged) return sub;
    changed = true;
    return { ...sub, msbs };
  });
  return changed ? { ...project, substations: nextSubs } : project;
}
