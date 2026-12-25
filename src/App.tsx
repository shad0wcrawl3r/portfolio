import { useEffect, useState } from 'react';
import { Nav } from './components/Nav';
import { Hero } from './components/Hero';
import { About } from './components/About';
import { Skills } from './components/Skills';
import { Experience } from './components/Experience';
import { Projects } from './components/Projects';
import { CaseStudies, Writing } from './components/CaseStudiesWriting';
import { Contact, Footer } from './components/Contact';
import { trackOnce } from './analytics';

const SECTIONS = ['about', 'projects', 'skills', 'experience', 'writing', 'contact'];

export default function App() {
  const [active, setActive] = useState<string>('');

  function onNav(id: string) {
    setActive(id);
    const el = document.getElementById(id);
    if (el) {
      window.scrollTo({ top: el.offsetTop - 80, behavior: 'smooth' });
    }
  }

  useEffect(() => {
    function onScroll() {
      const y = window.scrollY + 120;
      let current = ''; // nothing is active while the hero is on screen
      for (const id of SECTIONS) {
        const el = document.getElementById(id);
        if (el && el.offsetTop <= y) current = id;
      }
      if (current !== active) setActive(current);
    }
    onScroll(); // the browser may restore a scrolled position on reload
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [active]);

  // Count a section once it has held the screen for a second, not when scrolled past.
  useEffect(() => {
    if (!active) return;
    const id = setTimeout(() => trackOnce('section_viewed', { section: active }), 1000);
    return () => clearTimeout(id);
  }, [active]);

  return (
    <div className="page" data-screen-label="Portfolio">
      <Nav active={active} onNav={onNav} />
      <Hero />
      <About />
      <Projects />
      <Skills />
      <Experience />
      <CaseStudies />
      <Writing />
      <Contact />
      <Footer />
    </div>
  );
}
