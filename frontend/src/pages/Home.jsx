import { ArrowDown, ArrowRight, ArrowUpRight, Box, CalendarDays, LayoutGrid } from 'lucide-react'
import { Link } from 'react-router-dom'
import HeroShowcase from '../components/HeroShowcase.jsx'
import { Media, SectionTitle, TextLink } from '../components/UI.jsx'

const rooms = [
  ['Living room', 'living', 'Soft neutrals and room to unwind'],
  ['Bedroom', 'bedroom', 'Restful textures and tones'],
  ['Kitchen', 'kitchen', 'Spaces made for gathering'],
  ['Home office', 'office', 'A quieter place to work'],
]
const workflow = [
  [LayoutGrid, 'Find your style', 'Browse rooms and save the ideas you want to try.', '/gallery', 'Explore gallery'],
  [Box, 'Make it yours', 'Try finishes and arrange furniture in an interactive room planner.', '/studio', 'Open room planner'],
  [CalendarDays, 'Talk to a designer', 'Book a consultation for help bringing your plan together.', '/consultations', 'Meet the designers'],
]

export default function Home() {
  function scrollToExplore(event) {
    const section = document.getElementById('explore')
    if (!section) return
    event.preventDefault()
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    section.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' })
    if (window.location.hash !== '#explore') {
      window.history.replaceState(null, '', '#explore')
    }
  }

  return <>
    <section className="hero">
      <HeroShowcase>
        <div className="hero-copy">
          <h1>Make room<br />for <em>better living.</em></h1>
          <p>Find interiors you love, try ideas in 3D, and design a room that feels like yours.</p>
          <div className="hero-actions">
            <Link className="button light" to="/studio">Open the room planner <ArrowUpRight size={17} /></Link>
            <Link className="text-link action-shimmer" to="/gallery">Browse gallery <ArrowRight size={16} /></Link>
          </div>
          <a className="hero-anchor" href="#explore" onClick={scrollToExplore}><ArrowDown size={15} /> Explore rooms</a>
        </div>
      </HeroShowcase>
    </section>
    <section id="explore" className="wrap home-section">
      <SectionTitle label="DESIGN GALLERY" title="Find your starting point."
        description="Explore interiors by room and discover details worth keeping.">
        <TextLink to="/gallery">View full gallery</TextLink>
      </SectionTitle>
      <div className="category-grid">
        {rooms.map(([title, image, description]) => <Link className="category-card" key={image}
          to={'/gallery?category=' + encodeURIComponent(title)}>
          <div className="card-media"><Media src={'/images/' + image + '.webp'} alt={title} />
            <span className="circle-arrow"><ArrowUpRight size={17} /></span></div>
          <h3>{title}</h3><p>{description}</p>
        </Link>)}
      </div>
    </section>
    <section className="feature-band">
      <div className="wrap feature-inner">
        <Media src="/images/office.webp" alt="Quiet home office with built-in timber shelving" />
        <div><p className="eyebrow">THE ROOM PLANNER</p><h2>Try the layout<br /><em>before you move it.</em></h2>
          <p>Set the room dimensions, compare finishes and see where each piece fits. Switch to 3D to look around from another angle.</p>
          <Link className="button light" to="/studio">Start a room plan <ArrowUpRight size={17} /></Link></div>
      </div>
    </section>
    <section id="how-it-works" className="wrap home-section">
      <SectionTitle label="HOW IT WORKS" title="From idea to room." />
      <div className="workflow-grid">{workflow.map(([Icon, title, description, to, label]) =>
        <article key={title}><Icon size={24} strokeWidth={1.5} /><h3>{title}</h3><p>{description}</p>
          <TextLink to={to}>{label}</TextLink></article>)}</div>
    </section>
  </>
}
