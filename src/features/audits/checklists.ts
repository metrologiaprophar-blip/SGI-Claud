/**
 * Plantillas de listas de verificación (contenido del registro, no textos de interfaz). Al crear la auditoría
 * se copian como ítems propios, que el auditor puede ampliar. Referencias orientativas a la normativa vigente.
 */
export type ChecklistTemplateItem = { section: string; requirement: string; reference?: string };

export const CHECKLIST_TEMPLATES = {
  GMP: [
    {
      section: "Sistema de calidad",
      requirement:
        "El sistema de calidad farmacéutico está documentado y la dirección revisa su desempeño.",
      reference: "GMP cap. 1",
    },
    {
      section: "Sistema de calidad",
      requirement: "Las desviaciones se registran, investigan y cierran con CAPA eficaz.",
      reference: "GMP 1.4",
    },
    {
      section: "Personal",
      requirement: "El personal tiene funciones definidas y capacitación vigente en BPM.",
      reference: "GMP cap. 2",
    },
    {
      section: "Instalaciones y equipos",
      requirement: "Los equipos críticos están calificados, calibrados y con mantenimiento al día.",
      reference: "GMP cap. 3",
    },
    {
      section: "Documentación",
      requirement:
        "Los documentos están aprobados, vigentes y controlados; los registros cumplen ALCOA+.",
      reference: "GMP cap. 4",
    },
    {
      section: "Producción",
      requirement:
        "Los procesos se ejecutan según procedimientos aprobados y registros de lote completos.",
      reference: "GMP cap. 5",
    },
    {
      section: "Control de calidad",
      requirement: "Los resultados fuera de especificación se investigan según procedimiento.",
      reference: "GMP cap. 6",
    },
    {
      section: "Actividades tercerizadas",
      requirement: "Existen contratos de calidad con los terceros y se les audita.",
      reference: "GMP cap. 7",
    },
    {
      section: "Quejas y retiros",
      requirement:
        "Las quejas se investigan y el procedimiento de retiro se prueba con simulacros.",
      reference: "GMP cap. 8",
    },
    {
      section: "Autoinspección",
      requirement:
        "Se ejecuta el programa de autoinspecciones y se da seguimiento a sus hallazgos.",
      reference: "GMP cap. 9",
    },
  ],
  BPADT: [
    {
      section: "Organización",
      requirement: "Existe un responsable técnico y personal capacitado en BPADT.",
      reference: "BPADT",
    },
    {
      section: "Instalaciones",
      requirement:
        "Las áreas de almacenamiento están identificadas y separadas (cuarentena, rechazados, devoluciones).",
      reference: "BPADT",
    },
    {
      section: "Condiciones ambientales",
      requirement:
        "La temperatura y humedad se monitorean con sensores calibrados y las excursiones se evalúan.",
      reference: "BPADT",
    },
    {
      section: "Condiciones ambientales",
      requirement: "Las áreas están mapeadas térmicamente y la cadena de frío está calificada.",
      reference: "BPADT",
    },
    {
      section: "Recepción",
      requirement:
        "Los productos recibidos se inspeccionan y permanecen en cuarentena hasta su liberación.",
      reference: "BPADT",
    },
    {
      section: "Almacenamiento",
      requirement: "Se aplica FEFO y se controlan los vencimientos.",
      reference: "BPADT",
    },
    {
      section: "Despacho y transporte",
      requirement:
        "Solo se despacha producto liberado a clientes autorizados, con transporte calificado.",
      reference: "BPADT",
    },
    {
      section: "Devoluciones",
      requirement: "Las devoluciones se segregan y QA decide su destino.",
      reference: "BPADT",
    },
    {
      section: "Retiros",
      requirement:
        "El procedimiento de retiro de mercado se prueba con simulacros y es trazable por cliente.",
      reference: "BPADT",
    },
    {
      section: "Productos falsificados",
      requirement: "Existe un procedimiento para productos sospechosos o falsificados.",
      reference: "BPADT",
    },
  ],
  ISO9001: [
    {
      section: "Contexto",
      requirement: "Se determinan las cuestiones internas, externas y las partes interesadas.",
      reference: "ISO 9001 4.1–4.2",
    },
    {
      section: "Liderazgo",
      requirement: "La política de calidad está comunicada y se entiende.",
      reference: "ISO 9001 5.2",
    },
    {
      section: "Planificación",
      requirement: "Los riesgos y oportunidades se abordan y los objetivos se miden.",
      reference: "ISO 9001 6.1–6.2",
    },
    {
      section: "Apoyo",
      requirement:
        "Se asegura la competencia del personal y la información documentada está controlada.",
      reference: "ISO 9001 7.2, 7.5",
    },
    {
      section: "Operación",
      requirement: "Los proveedores externos se evalúan y se hace seguimiento de su desempeño.",
      reference: "ISO 9001 8.4",
    },
    {
      section: "Evaluación del desempeño",
      requirement: "Se realizan auditorías internas y la revisión por la dirección.",
      reference: "ISO 9001 9.2–9.3",
    },
    {
      section: "Mejora",
      requirement: "Las no conformidades se tratan con acciones correctivas eficaces.",
      reference: "ISO 9001 10.2",
    },
  ],
} satisfies Record<string, ChecklistTemplateItem[]>;

export type ChecklistTemplate = keyof typeof CHECKLIST_TEMPLATES;
export const CHECKLIST_TEMPLATE_KEYS = Object.keys(CHECKLIST_TEMPLATES) as ChecklistTemplate[];
