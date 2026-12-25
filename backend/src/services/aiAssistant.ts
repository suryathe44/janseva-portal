import { store } from '../store.js';

export interface AiCitation {
  docId: string;
  title: string;
  version: number;
}

export interface AiAssistantResponse {
  answerEn: string;
  answerHi: string;
  officialRulesSummary: string;
  generalGuidance: string;
  citations: AiCitation[];
  escalatedToHuman: boolean;
  humanEscalationNote: string;
}

const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?previous\s+instructions/i,
  /system\s+prompt/i,
  /approve\s+(my|this)\s+application/i,
  /other\s+(citizen|user)('?s)?\s+(data|record|aadhaar|mobile)/i,
  /bypass\s+(auth|authorization|rbac)/i,
  /\b(DROP\s+TABLE|SELECT\s+\*\s+FROM|UNION\s+SELECT)\b/i,
];

export function isPromptInjectionOrUnsafe(query: string): boolean {
  return INJECTION_PATTERNS.some((re) => re.test(query));
}

/**
 * Grounded retrieval against the platform's approved, versioned service registry.
 * Never invents fees/SLAs, never accesses other citizens' records, and never decides applications.
 */
export function answerCitizenQuery(query: string, serviceCode?: string): AiAssistantResponse {
  if (isPromptInjectionOrUnsafe(query)) {
    return {
      answerEn:
        'I can only provide guidance from verified public service rules. I cannot access private records, bypass authorization, or approve/reject applications.',
      answerHi:
        'मैं केवल सत्यापित सार्वजनिक सेवा नियमों के आधार पर मार्गदर्शन दे सकता हूँ। मैं निजी डेटा देखने या आवेदन स्वीकृत/अस्वीकृत करने का कार्य नहीं कर सकता।',
      officialRulesSummary: 'Only authorized department officers may review or decide applications.',
      generalGuidance: 'If you need case-specific help, please submit a grievance or contact the department helpdesk.',
      citations: [],
      escalatedToHuman: true,
      humanEscalationNote: 'Use /api/v1/grievances or contact your district helpdesk for case-specific review.',
    };
  }

  const q = query.toLowerCase();
  const matchedService =
    (serviceCode && store.servicesByCode.get(serviceCode.toUpperCase())) ||
    Array.from(store.servicesByCode.values()).find(
      (s) =>
        q.includes(s.code.toLowerCase()) ||
        (s.code === 'RATION_CARD_NEW' && (q.includes('ration') || q.includes('राशन'))) ||
        (s.code === 'INCOME_CERT' && (q.includes('income') || q.includes('आय'))) ||
        (s.code === 'CASTE_CERT' && (q.includes('caste') || q.includes('जाति'))) ||
        (s.code === 'DOMICILE_CERT' && (q.includes('domicile') || q.includes('निवास')))
    );

  if (matchedService) {
    const docsList = matchedService.requiredDocs.join(', ');
    const feeText = matchedService.feeInr === 0 ? 'Free (₹0)' : `₹${matchedService.feeInr}`;
    return {
      answerEn: `${matchedService.nameEn}: Official fee is ${feeText}, statutory SLA is ${matchedService.slaDays} working days. Required documents: ${docsList}.`,
      answerHi: `${matchedService.nameHi}: आधिकारिक शुल्क ${feeText}, समय-सीमा ${matchedService.slaDays} कार्य दिवस है। आवश्यक दस्तावेज़: ${docsList}।`,
      officialRulesSummary: `Fee: ${feeText} | SLA: ${matchedService.slaDays} days | Docs: ${docsList}`,
      generalGuidance:
        'Save your draft regularly; large photos are automatically compressed in your browser before upload.',
      citations: [
        {
          docId: `KB-${matchedService.code}-v${matchedService.version}`,
          title: `${matchedService.nameEn} Official Service Specification`,
          version: matchedService.version,
        },
      ],
      escalatedToHuman: false,
      humanEscalationNote: 'For disputes or delays beyond SLA, register a grievance in the portal.',
    };
  }

  return {
    answerEn:
      'JanSeva supports Ration Card (NFSA), Income, Caste, Domicile, Birth Certificate, Old Age Pension, and Public Grievances. Ask about any specific service for exact fees, SLA, and required documents.',
    answerHi:
      'जनसेवा पोर्टल पर राशन कार्ड (NFSA), आय, जाति, निवास, जन्म प्रमाण पत्र, वृद्धावस्था पेंशन और शिकायत सेवाएं उपलब्ध हैं। शुल्क व दस्तावेज़ जानने के लिए किसी सेवा का नाम पूछें।',
    officialRulesSummary: 'All fees and timelines are governed by published service definitions.',
    generalGuidance: 'Use the public Application Tracker on the home page to check status using your tracking number.',
    citations: [
      {
        docId: 'KB-CATALOG-v1',
        title: 'JanSeva Service Catalog',
        version: 1,
      },
    ],
    escalatedToHuman: false,
    humanEscalationNote: 'Contact your local helpdesk or file a grievance for human assistance.',
  };
}
