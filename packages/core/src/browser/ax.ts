import type { CDPSession, Page } from 'playwright';
import { describeElementInPage, type ElementInfo } from './element.js';

/** Nó da árvore de acessibilidade calculada pelo Chromium (CDP `Accessibility`). */
export interface AxNode {
  backendId: number | null;
  role: string;
  name: string;
  description: string;
  ignored: boolean;
  /** Nível de cabeçalho (`aria-level` efetivo), quando houver. */
  level: number | null;
}

interface RawAxValue {
  value?: unknown;
}
interface RawAxNode {
  ignored?: boolean;
  role?: RawAxValue;
  name?: RawAxValue;
  description?: RawAxValue;
  properties?: { name: string; value?: RawAxValue }[];
  backendDOMNodeId?: number;
}

const str = (v: RawAxValue | undefined) => (typeof v?.value === 'string' ? v.value : '');

/**
 * Sessão CDP da página. A árvore e os nomes são os calculados pelo próprio
 * Chromium: a regra não reimplementa o cálculo de nome acessível. Somente o
 * documento principal; iframes ficam fora.
 */
export class AccessibilitySnapshot {
  private constructor(
    private readonly cdp: CDPSession,
    readonly nodes: readonly AxNode[],
  ) {}

  static async capture(page: Page): Promise<AccessibilitySnapshot> {
    const cdp = await page.context().newCDPSession(page);
    const { nodes } = (await cdp.send('Accessibility.getFullAXTree')) as { nodes: RawAxNode[] };
    const parsed = nodes.map<AxNode>((n) => {
      const level = n.properties?.find((p) => p.name === 'level')?.value?.value;
      return {
        backendId: n.backendDOMNodeId ?? null,
        role: str(n.role),
        name: str(n.name).trim(),
        description: str(n.description).trim(),
        ignored: n.ignored === true,
        level: typeof level === 'number' ? level : null,
      };
    });
    return new AccessibilitySnapshot(cdp, parsed);
  }

  /** Nós expostos (não ignorados) com um dos papéis informados. */
  exposed(...roles: string[]): AxNode[] {
    return this.nodes.filter((n) => !n.ignored && roles.includes(n.role));
  }

  byBackendId(): Map<number, AxNode> {
    const map = new Map<number, AxNode>();
    for (const n of this.nodes) if (n.backendId !== null) map.set(n.backendId, n);
    return map;
  }

  /** Descreve no DOM os elementos dos nós informados (seletor, HTML, visibilidade…). */
  async describe(backendIds: readonly number[]): Promise<Map<number, ElementInfo>> {
    const out = new Map<number, ElementInfo>();
    for (const backendNodeId of backendIds) {
      const info = await this.describeOne(backendNodeId);
      if (info) out.set(backendNodeId, info);
    }
    return out;
  }

  /** Elementos do DOM que casam com o seletor, com o backendId para cruzar com a árvore. */
  async query(selector: string): Promise<{ backendId: number; info: ElementInfo }[]> {
    const { root } = (await this.cdp.send('DOM.getDocument', { depth: 0 })) as {
      root: { nodeId: number };
    };
    const { nodeIds } = (await this.cdp.send('DOM.querySelectorAll', {
      nodeId: root.nodeId,
      selector,
    })) as { nodeIds: number[] };
    const out: { backendId: number; info: ElementInfo }[] = [];
    for (const nodeId of nodeIds) {
      const { node } = (await this.cdp.send('DOM.describeNode', { nodeId })) as {
        node: { backendNodeId: number };
      };
      const info = await this.describeOne(node.backendNodeId);
      if (info) out.push({ backendId: node.backendNodeId, info });
    }
    return out;
  }

  async dispose(): Promise<void> {
    await this.cdp.detach().catch(() => undefined);
  }

  private async describeOne(backendNodeId: number): Promise<ElementInfo | null> {
    try {
      const { object } = (await this.cdp.send('DOM.resolveNode', { backendNodeId })) as {
        object: { objectId?: string };
      };
      if (!object.objectId) return null;
      const { result } = (await this.cdp.send('Runtime.callFunctionOn', {
        objectId: object.objectId,
        functionDeclaration: describeElementInPage.toString(),
        returnByValue: true,
      })) as { result: { value?: ElementInfo } };
      return result.value ?? null;
    } catch {
      return null; // nó de texto ou removido do DOM
    }
  }
}
