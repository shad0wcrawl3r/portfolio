import { SectionHeader } from './SectionHeader';
import { profile } from '../data/profile';

export function About() {
  return (
    <section className="kit-about">
      <SectionHeader number={1} label="About" id="about" />
      <div className="about-grid">
        <div className="about-body">
          {profile.about.map((para) => <p key={para}>{para}</p>)}
          {/* <p> */}
          {/*   Cybersecurity graduate with 5+ years of experience across SIEM engineering, DevOps, and R&amp;D leadership. Focused on secure infrastructure and platform engineering, building resilient systems with strong observability and security foundations. */}
          {/* </p> */}
          {/* <p> */}
          {/*   Experienced in distributed systems, logging pipelines, and automation, with hands-on work across CI/CD, infrastructure-as-code, and low-level system environments. */}
          {/* </p> */}
          {/* <p> */}
          {/*   Cybersecurity graduate with 5+ years of experience across SIEM engineering, DevOps, and R&amp;D leadership. */}
          {/*   Currently focused on secure infrastructure and platform engineering, with an emphasis on designing resilient, */}
          {/*   security-hardened systems and scalable detection-ready environments. */}
          {/* </p> */}
          {/* <p> */}
          {/*   Strong background in distributed systems, logging pipelines, and automation, with hands-on experience building */}
          {/*   secure-by-design infrastructure, improving observability, and strengthening detection and response workflows. */}
          {/*   Comfortable working across the stack—from CI/CD and infrastructure-as-code to system internals and kernel-level namespaces. */}
          {/* </p> */}
          {/* <p> */}
          {/*   Cybersecurity graduate with 5+ years across SIEM engineering, DevOps, */}
          {/*   and R&amp;D leadership. Focused on detection engineering, infrastructure */}
          {/*   security, and system-level experimentation. */}
          {/* </p> */}
          {/* <p> */}
          {/*   Strong background in distributed systems, logging pipelines, and */}
          {/*   automation. Comfortable moving between a playbook runtime and a */}
          {/*   kernel namespace in the same afternoon. */}
          {/* </p> */}
        </div>
        <div className="about-side">
          {profile.facts.map(({ k, v }) => (
            <div className="about-row" key={k}><span className="k">{k}</span><span className="v">{v}</span></div>
          ))}
          {/* <div className="about-row"><span className="k">pgp</span><span className="v">0xA1B2 · C3D4 · E5F6</span></div> */}
        </div>
      </div>
    </section>
  );
}
