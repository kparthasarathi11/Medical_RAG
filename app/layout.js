import './globals.css';

export const metadata = {
  title: 'MedInfo Assistant',
  description: 'Medical information assistant answering from FDA drug labels, with citations, refusals and adverse event routing.',
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>
        <header className="top">
          <a className="brand" href="/">MedInfo Assistant</a>
          <nav>
            <a href="/">Ask</a>
            <a href="/evals">Evals</a>
            <a href="/safety">Safety inbox</a>
          </nav>
        </header>
        <main>{children}</main>
        <footer className="foot">
          A portfolio project. Answers come from public FDA drug labels only and are information, not medical advice.
        </footer>
      </body>
    </html>
  );
}
