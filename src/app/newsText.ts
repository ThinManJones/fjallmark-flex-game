// The page recognises some news by its wording. Each pattern knows both languages, because the news kept in a saved game stays in
// the language it was written in.

export const NEWS = {
  /** A visit: the answer of the customer. */
  refused: / turns you down| tackar nej/, signed: / signs with | skriver avtal med /,
  matched: /matched your offer|matchade ditt bud/,
  bigProject: /^(Big project|Stort projekt): /,
  /** The year's end: year, coldest hour, overload hours. */
  closing: /^(\d{4}) (?:closes\. Coldest hour|är till ända\. Kallaste timmen) (-?\d+) °C, (\d+) /,
  bankrupt: / (?:is declared bankrupt|försätts i konkurs)/,
  takeover: /buys the struggling|wins a hostile bid for|köper det krisande|vinner ett fientligt bud på/,
  entrant: / (?:enters the market|ger sig in på marknaden)\./,
  crisis: /energy crisis|energikris/i, crisisNow: /^(Energy crisis|Energikris):/, crisisAhead: /looming|i sikte/,
  opening: /\bopens\b|may now buy|öppnar|får nu köpa/,
  storm: /^(.+?): (.+)\. (\d+) (?:thousand customers out|tusen kunder utan ström)/,
  transformerDown: /^(?:The transformer in|Transformatorn i) (.+?) (?:breaks down|fails under|går sönder|ger upp under)/,
  ownNews: /^(Research done|Task force|Forskning klar|Specialgruppen):/,
  gridRoutine: /^(The grid company (orders|will)|Nätbolaget (beställer|upphandlar))/,
  standard: /standard equipment|standardutrustning/,
  tenderRoutine: /^(Winter peak reserve|The grid company will tender|Vinterns effektreserv|Nätbolaget upphandlar)/,
  moved: /(?:moved to|gick över till) (.+?): ([\d.,]+) MW (?:lost|förlorade)/,
  soldTown: /(?:sell everything in .+? to|säljer allt i .+? till) (.+?) (?:for|för) /,
};
/** Research finished by a flexibility company or a grid company. */
export const isReady = (text: string, name: string): boolean => text.startsWith(`${name} is ready.`) || text.startsWith(`${name} är klar.`) || text.startsWith(`Research done: ${name}.`) || text.startsWith(`Forskning klar: ${name}.`);
