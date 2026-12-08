import { SectionHeader } from './SectionHeader';
import { hasCaseStudies } from './CaseStudiesWriting';

export function Contact() {
  return (
    <section className="kit-contact">
      <SectionHeader number={hasCaseStudies ? 7 : 6} label="Contact" id="contact" />
      <div className="contact-term terminal">
        <div className="term-head">
          <span className="term-dots" aria-hidden><i /><i /><i /></span>
          <span>~/contact — zsh</span>
        </div>
        <div className="term-body">
          <div><span className="p">$</span><span className="cmd">cat contacts.txt</span></div>
          <div className="out contact-row">
            <span className="k">github</span>
            <a href="https://github.com/shad0wcrawl3r">github.com/shad0wcrawl3r</a>
          </div>
          <div className="out contact-row">
            <span className="k">linkedin</span>
            <a href="https://linkedin.com/in/ashwinbelbase">linkedin.com/in/ashwinbelbase</a>
          </div>
          <div className="out contact-row">
            <span className="k">email</span>
            <a href="mailto:ashwin@shadowcrawler.dev">ashwin@shadowcrawler.dev</a>
          </div>
          <div className="gap" />
          <div><span className="p">$</span><span className="cur" aria-hidden /></div>
        </div>
      </div>
    </section>
  );
}

export function Footer() {
  return (
    <footer className="kit-footer">
      <span>~/ashwin.belbase · {new Date().getFullYear()}</span>
      <span className="sep">/</span>
      <span>built with html, css, and reasonable opinions</span>
      <span className="sep">/</span>
      <span>Disclosure: Designed by Claude Design</span>
      <span className="sep">/</span>
      <span title={`Built ${__BUILD_TIME__}`}>
        build{' '}
        {__BUILD_SHA__ === 'dev' ? (
          __BUILD_SHA__
        ) : (
          <a href={`https://github.com/shad0wcrawl3r/portfolio/commit/${__BUILD_SHA__}`} target="_blank" rel="noopener noreferrer" className="footer-sha">
            {__BUILD_SHA__}
          </a>
        )}
      </span>
    </footer>
  );
}
