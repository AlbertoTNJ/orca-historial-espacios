// Contrato panel <-> worker, declarado una sola vez: lo leen src/panel.tsx y src/worker.ts.
export {}

/** Una conversación del histórico de Orca, ya preparada para pintarla. */
export type Sesion = {
  sessionId: string
  agent: string
  title: string
  updatedAt: number
  messageCount: number
  running: boolean
  /** Espacio de trabajo al que pertenece; null si Orca no lo sabe. */
  workspaceId: string | null
}

/** Un espacio de trabajo de Orca con sus conversaciones (las más recientes primero). */
export type Espacio = {
  id: string
  nombre: string
  proyecto: string
  /** Espacio del que cuelga en el árbol de Orca (ACME → CUSTOMERS); null si es raíz. */
  padre: string | null
  sesiones: Sesion[]
}

export type Historial = {
  espacios: Espacio[]
  /** Conversaciones que Orca no ata a ningún espacio de trabajo que exista hoy. */
  sinEspacio: Sesion[]
  total: number
  /** Orca cortó la lista: hay más conversaciones de las que ha devuelto. */
  truncado: boolean
  /** Error al leer quién cuelga de quién (el árbol saldrá plano). */
  avisoPadres: string | null
  /** Error al leer la base interna de Orca (el agrupado por espacio no estará completo). */
  avisoBd: string | null
  cargadoEn: number
}

declare module 'orca' {
  interface PluginRequests {
    /** Lee el histórico de Orca y lo agrupa por espacio de trabajo. */
    'historial.cargar': { output: Historial }
    /** Reanuda una conversación en su espacio de trabajo y lo muestra. */
    'historial.reanudar': {
      input: { sessionId: string; agent: string; workspaceId: string }
      output: { ok: boolean; started?: boolean; error?: string }
    }
    /** Muestra un espacio de trabajo en Orca, como al pulsarlo en el árbol de la izquierda. */
    'historial.abrirEspacio': { input: { workspaceId: string }; output: { ok: boolean; error?: string } }
  }
}
