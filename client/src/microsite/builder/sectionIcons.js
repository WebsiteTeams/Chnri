import {
  LayoutTemplate, Columns2, Info, Star, MapPinned, Images, LayoutGrid, Sofa, Map, MapPin, User, IndianRupee,
  Mail, Phone, MessageCircle, CalendarCheck, Download, Quote, HelpCircle, Type, Image, PanelLeft, Minus,
  MoveVertical, PanelBottom, Layers,
} from 'lucide-react';

const ICONS = {
  hero: LayoutTemplate, splitHero: Columns2, overview: Info, highlights: Star, imageMap: MapPinned,
  gallery: Images, masonryGallery: LayoutGrid, amenities: Sofa, floorPlan: Map, location: MapPin,
  ownerInfo: User, pricing: IndianRupee, enquiryForm: Mail, callCta: Phone, whatsappCta: MessageCircle,
  siteVisitCta: CalendarCheck, brochureCta: Download, testimonials: Quote, faq: HelpCircle, text: Type,
  image: Image, imageText: PanelLeft, divider: Minus, spacer: MoveVertical, footer: PanelBottom,
};

export const sectionIcon = (type) => ICONS[type] || Layers;
