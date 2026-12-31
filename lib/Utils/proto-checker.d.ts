export interface ProtoSchema {
    enums: Map<string, Map<string, number>>;
    messages: Map<string, Set<string>>;
}
export interface ProtoProblem {
    severity: 'error' | 'warn';
    kind: string;
    message: string;
    enum?: string;
    type?: string;
}
export declare function parseDts(text: string): ProtoSchema;
export declare function parseJs(text: string): ProtoSchema;
export declare function validateSchema(schema: Pick<ProtoSchema, 'enums'>): ProtoProblem[];
export declare function compareDtsAndJs(dts: ProtoSchema, js: ProtoSchema): ProtoProblem[];
export declare function fingerprintSchema(schema: ProtoSchema): string;
export declare function compareToReference(current: ProtoSchema, reference: ProtoSchema): {
    addedEnums: string[];
    removedEnums: string[];
    changedEnumValues: { enum: string; name: string; current?: number; reference?: number }[];
    addedMessages: string[];
    removedMessages: string[];
};
export declare function roundTrip(proto: Record<string, any>, samples: { type: string; value: unknown }[]): ProtoProblem[];
export declare function checkWAProtoDir(dir: string): {
    counts: { dtsEnums: number; jsEnums: number; dtsMessages: number; jsMessages: number };
    fingerprint: { dts: string; js: string };
    problems: ProtoProblem[];
    ok: boolean;
};
