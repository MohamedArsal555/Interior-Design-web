import { useState } from 'react'

const slides = [
  {
    id: 'living',
    src: '/images/living.webp',
    title: 'Living room',
    style: 'Warm modern',
    alt: 'A sunlit modern living room with a cream sofa, walnut shelving and warm oak flooring',
  },
  {
    id: 'bedroom',
    src: '/images/bedroom.webp',
    title: 'Bedroom',
    style: 'Restful linen',
    alt: 'Soft linen bedroom with warm timber furniture and oak beams',
  },
  {
    id: 'kitchen',
    src: '/images/kitchen.webp',
    title: 'Kitchen',
    style: 'Soft timber',
    alt: 'Warm contemporary kitchen with natural wood cabinetry and sunlit counter',
  },
  {
    id: 'office',
    src: '/images/office.webp',
    title: 'Home office',
    style: 'Quiet focus',
    alt: 'Quiet home office with built-in timber shelving',
  },
]

export default function HeroShowcase({ children }) {
  const [{ activeIndex, prevIndex }, setSlide] = useState({ activeIndex: 0, prevIndex: -1 })

  function goTo(nextIndex) {
    setSlide(current => {
      if (nextIndex === current.activeIndex) return current
      return { activeIndex: nextIndex, prevIndex: current.activeIndex }
    })
  }

  const active = slides[activeIndex]

  return (
    <div className="hero-stage">
      <div className="hero-backdrop" aria-hidden="true">
        {slides.map((slide, index) => {
          const isActive = index === activeIndex
          const isPrev = index === prevIndex
          return (
            <div
              key={slide.id}
              className={'hero-slide' + (isActive ? ' is-active' : '') + (isPrev ? ' is-prev' : '')}
            >
              <img src={slide.src} alt={slide.alt} />
            </div>
          )
        })}
        <div className="hero-scrim" />
        <div className="hero-sheen" />
        <div className="hero-corners">
          <span />
          <span />
          <span />
          <span />
        </div>
      </div>

      <div className="wrap hero-inner">
        {children}
        <div className="hero-meta">
          <div className="photo-caption">
            <div key={active.id} className="hero-caption-copy">
              <span>{active.title}</span>
              <span>{active.style}</span>
            </div>
            <div className="hero-dots" role="group" aria-label="Room showcase slides">
              {slides.map((slide, index) => {
                const isActive = index === activeIndex
                return (
                  <button
                    key={slide.id}
                    type="button"
                    className={'hero-dot' + (isActive ? ' is-active' : '')}
                    aria-label={`Show ${slide.title}`}
                    aria-pressed={isActive}
                    onClick={() => goTo(index)}
                  >
                    {isActive && (
                      <span
                        className="hero-dot-fill"
                        onAnimationEnd={() => goTo((index + 1) % slides.length)}
                      />
                    )}
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
