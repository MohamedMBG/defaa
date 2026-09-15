# Legal assistant data handling

The internal legal assistant requires `dossier.view` and does not load a
client's dossiers, documents, or notes. It receives the lawyer's current
question, up to six prior chat messages (each limited to 600 characters), and
the law passages selected for that request. The question, prior messages, and
selected passages are sent to the configured answer provider so it can produce
a cited analysis.

Conversation state exists only in the browser while the page is open. The API
does not persist chat history, and its application logs and audit events omit
question, answer, conversation, and passage content. The audit records the
membership, whether an answer was grounded, citation counts, and a bounded
internal outcome reason.

The assistant is intended for anonymized, abstract facts. The Arabic interface
warns lawyers not to enter client names, identifiers, or confidential facts and
states that prompts are sent to the configured model provider. Before
production use, the firm must review the selected provider's applicable data
processing and retention terms under its own confidentiality policy. A product
configuration change does not make the assistant suitable for sending
identifiable case material.

The provider receives prompts only for legal questions. Explicit requests to
quote a numbered provision are served from stored corpus rows without a model
call. The application does not change a dossier, deadline, task, or document as
a result of an answer; a lawyer must review and take any proposed action.
