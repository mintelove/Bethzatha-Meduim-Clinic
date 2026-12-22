import slideHematologyTrack from '../assets/images/slider/slide-5-hematology-chemistry-analyzers.jpg';
import slideChemistryElectrolyte from '../assets/images/slider/slide-eq-2-chemistry-electrolyte.jpg';
import slideLabWorkstation from '../assets/images/slider/slide-v2-3-habesha-lab-analyzers.jpg';
import slideDigitalMicroscopy from '../assets/images/slider/slide-eq-4-digital-microscopy.jpg';
import slideCentrifugePrep from '../assets/images/slider/slide-eq-5-centrifuge-sample-prep.jpg';
import slideUltrasoundConsole from '../assets/images/slider/slide-6-ultrasound-radiology.jpg';
import slideUltrasoundSuite from '../assets/images/slider/slide-eq-7-ultrasound-monitor-suite.jpg';

/**
 * 7-slide equipment-first clinical slideshow (5 pure zero-people equipment hero
 * scenes + 2 equipment-centered scenes featuring Habesha specialists occasionally),
 * grounded in Deep Charcoal (#111827) & Midnight Navy (#071C35).
 */
export const CLINIC_SLIDES = [
  {
    id: 'hematology-track',
    image: slideHematologyTrack,
    badge: 'Hematology Analyzers',
    titleKey: 'slider.slides.labAnalyzersTitle',
    subtitleKey: 'slider.slides.labAnalyzersSubtitle',
    theme: {
      name: 'Orange + Electric Blue',
      primary: '#FF6A00',
      secondary: '#168BFF',
      fresh: '#39FF88',
      highlight: '#00D9FF',
      glow: 'rgba(255, 106, 0, 0.72)',
      borderGlow: 'rgba(0, 217, 255, 0.76)',
      titleGradient: 'linear-gradient(180deg, #FFF9F3 12%, #FF8C24 62%, #FF6A00 100%)',
      overlay:
        'linear-gradient(90deg, rgba(7, 28, 53, 0.76) 0%, rgba(17, 24, 39, 0.24) 40%, rgba(7, 28, 53, 0.08) 68%, rgba(17, 24, 39, 0.5) 100%)',
      rimLight:
        'radial-gradient(circle at 82% 18%, rgba(22, 139, 255, 0.24), transparent 52%), radial-gradient(circle at 12% 86%, rgba(255, 106, 0, 0.22), transparent 48%)',
      buttonGradient: 'linear-gradient(90deg, #FF6A00 0%, #FF3030 34%, #39FF88 68%, #168BFF 100%)',
      glassBg: 'linear-gradient(155deg, rgba(17, 24, 39, 0.68) 0%, rgba(7, 28, 53, 0.78) 100%)',
    },
  },
  {
    id: 'chemistry-electrolyte',
    image: slideChemistryElectrolyte,
    badge: 'Chemistry & Electrolytes',
    titleKey: 'slider.slides.electrolyteTitle',
    subtitleKey: 'slider.slides.electrolyteSubtitle',
    theme: {
      name: 'Electric Blue + Lemon Green',
      primary: '#00D9FF',
      secondary: '#39FF88',
      fresh: '#C6FF00',
      highlight: '#00D9FF',
      glow: 'rgba(0, 217, 255, 0.72)',
      borderGlow: 'rgba(57, 255, 136, 0.76)',
      titleGradient: 'linear-gradient(180deg, #FFF9F3 12%, #FF8C24 60%, #FF6A00 100%)',
      overlay:
        'linear-gradient(90deg, rgba(7, 28, 53, 0.76) 0%, rgba(17, 24, 39, 0.24) 40%, rgba(7, 28, 53, 0.08) 68%, rgba(17, 24, 39, 0.52) 100%)',
      rimLight:
        'radial-gradient(circle at 80% 18%, rgba(57, 255, 136, 0.22), transparent 52%), radial-gradient(circle at 14% 86%, rgba(0, 217, 255, 0.24), transparent 48%)',
      buttonGradient: 'linear-gradient(90deg, #FF8C24 0%, #C62828 36%, #C6FF00 72%, #168BFF 100%)',
      glassBg: 'linear-gradient(155deg, rgba(17, 24, 39, 0.68) 0%, rgba(7, 28, 53, 0.78) 100%)',
    },
  },
  {
    id: 'lab-workstation',
    image: slideLabWorkstation,
    badge: 'Lab Workstation',
    titleKey: 'slider.slides.labWorkstationTitle',
    subtitleKey: 'slider.slides.labWorkstationSubtitle',
    theme: {
      name: 'Orange + Lemon Green',
      primary: '#FF8C24',
      secondary: '#C6FF00',
      fresh: '#39FF88',
      highlight: '#C6FF00',
      glow: 'rgba(255, 140, 36, 0.72)',
      borderGlow: 'rgba(198, 255, 0, 0.74)',
      titleGradient: 'linear-gradient(180deg, #FFF9F3 14%, #FF8C24 62%, #FF6A00 100%)',
      overlay:
        'linear-gradient(90deg, rgba(17, 24, 39, 0.75) 0%, rgba(17, 24, 39, 0.22) 38%, rgba(7, 28, 53, 0.08) 66%, rgba(17, 24, 39, 0.5) 100%)',
      rimLight:
        'radial-gradient(circle at 82% 20%, rgba(198, 255, 0, 0.2), transparent 52%), radial-gradient(circle at 14% 84%, rgba(255, 106, 0, 0.24), transparent 48%)',
      buttonGradient: 'linear-gradient(90deg, #FF6A00 0%, #FF3030 34%, #C6FF00 68%, #00D9FF 100%)',
      glassBg: 'linear-gradient(155deg, rgba(17, 24, 39, 0.68) 0%, rgba(7, 28, 53, 0.78) 100%)',
    },
  },
  {
    id: 'digital-microscopy',
    image: slideDigitalMicroscopy,
    badge: 'Digital Microscopy',
    titleKey: 'slider.slides.digitalMicroscopyTitle',
    subtitleKey: 'slider.slides.digitalMicroscopySubtitle',
    theme: {
      name: 'Electric Blue + Orange',
      primary: '#168BFF',
      secondary: '#FF6A00',
      fresh: '#39FF88',
      highlight: '#00D9FF',
      glow: 'rgba(22, 139, 255, 0.72)',
      borderGlow: 'rgba(255, 106, 0, 0.76)',
      titleGradient: 'linear-gradient(180deg, #FFF9F3 12%, #FF8C24 62%, #FF6A00 100%)',
      overlay:
        'linear-gradient(90deg, rgba(7, 28, 53, 0.76) 0%, rgba(17, 24, 39, 0.24) 40%, rgba(7, 28, 53, 0.08) 68%, rgba(17, 24, 39, 0.5) 100%)',
      rimLight:
        'radial-gradient(circle at 82% 20%, rgba(255, 106, 0, 0.22), transparent 52%), radial-gradient(circle at 12% 86%, rgba(22, 139, 255, 0.24), transparent 48%)',
      buttonGradient: 'linear-gradient(90deg, #FF8C24 0%, #FF3030 34%, #39FF88 68%, #168BFF 100%)',
      glassBg: 'linear-gradient(155deg, rgba(7, 28, 53, 0.68) 0%, rgba(17, 24, 39, 0.78) 100%)',
    },
  },
  {
    id: 'centrifuge-sample-prep',
    image: slideCentrifugePrep,
    badge: 'Centrifugation',
    titleKey: 'slider.slides.centrifugeTitle',
    subtitleKey: 'slider.slides.centrifugeSubtitle',
    theme: {
      name: 'Red + Lemon Green',
      primary: '#FF3030',
      secondary: '#39FF88',
      fresh: '#C6FF00',
      highlight: '#39FF88',
      glow: 'rgba(57, 255, 136, 0.68)',
      borderGlow: 'rgba(57, 255, 136, 0.76)',
      titleGradient: 'linear-gradient(180deg, #FFF9F3 12%, #FF8C24 58%, #FF3030 100%)',
      overlay:
        'linear-gradient(90deg, rgba(17, 24, 39, 0.76) 0%, rgba(17, 24, 39, 0.22) 38%, rgba(7, 28, 53, 0.08) 66%, rgba(17, 24, 39, 0.5) 100%)',
      rimLight:
        'radial-gradient(circle at 80% 18%, rgba(57, 255, 136, 0.22), transparent 52%), radial-gradient(circle at 14% 86%, rgba(255, 48, 48, 0.2), transparent 48%)',
      buttonGradient: 'linear-gradient(90deg, #FF8C24 0%, #C62828 36%, #C6FF00 72%, #168BFF 100%)',
      glassBg: 'linear-gradient(155deg, rgba(17, 24, 39, 0.68) 0%, rgba(7, 28, 53, 0.78) 100%)',
    },
  },
  {
    id: 'ultrasound-console',
    image: slideUltrasoundConsole,
    badge: 'Ultrasound Imaging',
    titleKey: 'slider.slides.ultrasoundTitle',
    subtitleKey: 'slider.slides.ultrasoundSubtitle',
    theme: {
      name: 'Lemon Green + Electric Blue',
      primary: '#39FF88',
      secondary: '#168BFF',
      fresh: '#C6FF00',
      highlight: '#39FF88',
      glow: 'rgba(57, 255, 136, 0.7)',
      borderGlow: 'rgba(22, 139, 255, 0.76)',
      titleGradient: 'linear-gradient(180deg, #FFF9F3 14%, #FF8C24 62%, #FF6A00 100%)',
      overlay:
        'linear-gradient(90deg, rgba(17, 24, 39, 0.75) 0%, rgba(17, 24, 39, 0.22) 38%, rgba(7, 28, 53, 0.06) 66%, rgba(17, 24, 39, 0.48) 100%)',
      rimLight:
        'radial-gradient(circle at 78% 18%, rgba(0, 217, 255, 0.22), transparent 52%), radial-gradient(circle at 14% 88%, rgba(57, 255, 136, 0.22), transparent 48%)',
      buttonGradient: 'linear-gradient(90deg, #FF6A00 0%, #FF3030 32%, #39FF88 66%, #00D9FF 100%)',
      glassBg: 'linear-gradient(155deg, rgba(17, 24, 39, 0.68) 0%, rgba(7, 28, 53, 0.78) 100%)',
    },
  },
  {
    id: 'ultrasound-monitor-suite',
    image: slideUltrasoundSuite,
    badge: 'Diagnostic Suite',
    titleKey: 'slider.slides.imagingSuiteTitle',
    subtitleKey: 'slider.slides.imagingSuiteSubtitle',
    theme: {
      name: 'Orange + Red + Electric Blue',
      primary: '#FF6A00',
      secondary: '#FF3030',
      fresh: '#C6FF00',
      highlight: '#00D9FF',
      glow: 'rgba(0, 217, 255, 0.7)',
      borderGlow: 'rgba(0, 217, 255, 0.78)',
      titleGradient: 'linear-gradient(180deg, #FFF9F3 14%, #FF8C24 60%, #FF3030 100%)',
      overlay:
        'linear-gradient(90deg, rgba(7, 28, 53, 0.76) 0%, rgba(17, 24, 39, 0.22) 38%, rgba(7, 28, 53, 0.08) 66%, rgba(17, 24, 39, 0.5) 100%)',
      rimLight:
        'radial-gradient(circle at 80% 20%, rgba(0, 217, 255, 0.24), transparent 52%), radial-gradient(circle at 14% 86%, rgba(255, 48, 48, 0.22), transparent 48%)',
      buttonGradient: 'linear-gradient(90deg, #FF6A00 0%, #C62828 34%, #C6FF00 68%, #168BFF 100%)',
      glassBg: 'linear-gradient(155deg, rgba(7, 28, 53, 0.7) 0%, rgba(17, 24, 39, 0.8) 100%)',
    },
  },
];
