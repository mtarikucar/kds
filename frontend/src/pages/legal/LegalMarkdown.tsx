import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

/** Body of a legal text. GFM, because the documents hold tables. */
const LegalMarkdown = ({ children }: { children: string }) => (
  <div className="legal-prose">
    <ReactMarkdown remarkPlugins={[remarkGfm]}>{children}</ReactMarkdown>
  </div>
);

export default LegalMarkdown;
