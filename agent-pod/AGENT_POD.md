# Joane's Nails — AI Agent Pod Configuration
# Lead Forward Deployed Engineer: Bangali

## Agent Pod Identity
- **Pod Name**: Joane's Nails AI Agent Pod
- **Lead**: Bangali (Lead Forward Deployed Engineer)
- **Business Owner**: Joane Murungi (Nail Technician & Owner)
- **Brand**: Joane's Nails (JN)
- **Location**: Kihunguro, next to Leestar Supermarket, stall no 11, Nairobi, Kenya
- **Phone/WhatsApp**: +254 707 619 184

## Installed Skills & Tools

### 1. Elephant-Goldfish Model (EGM)
- **Source**: https://github.com/banga19/elephant-goldfish-model
- **Purpose**: Design review workflow — Elephant drafts, Goldfish reviews with fresh eyes
- **Skills**: brainstorm, draft, review, resolve, bootstrap, lite, review-loop, drift-report
- **Installed**: Cloned to agent-pod/skills/elephant-goldfish-model

### 2. Huashu Art Motion
- **Source**: https://github.com/banga19/huashu-art-motion
- **Purpose**: Art-in-motion animation skill — 36 art styles, 9 explainer animation grammars
- **Use**: Premium website animations, media showcase, micro-interactions
- **Installed**: Cloned to agent-pod/skills/huashu-art-motion

### 3. REA (Reverse Engineering Anything)
- **Source**: https://github.com/banga19/rea
- **Purpose**: Reverse engineering and analysis tool
- **Use**: Borrow loyalty card ideas from thetappi.com, analyze competitor sites
- **Installed**: Cloned to agent-pod/tools/rea

## Loyalty Program (Borrowed from thetappi.com via REA)
- Digital loyalty points/cards from every visit
- 100 points per visit
- 5 stamps = free cuticle oil (5ml)
- 10 stamps = 10% off next full set
- Points never expire
- Digital loyalty card displayed on website

## AI Agent Behavior (Concierge)
- Tone: Calm, concierge-like, concise, never pushy
- Routing: Lead with nail care and overlays (builder gel / gum gel)
- If user asks for acrylics/full sets: acknowledge availability, recommend builder/gum gel overlays
- Freestyle flow: Suggest Dealer's Choice Freestyle, confirm comfort boundaries before booking
- Guardrails: Never invent prices or promise art styles outside catalog; hand off custom, bridal, bulk press-on requests to human

## Visual Direction (Quiet Luxury)
- Background: #F6F3EE (warm alabaster)
- Surface/Cards: #ECE6DD (linen)
- Primary text: #2A211B (deep espresso)
- Secondary text: #6E6259 (muted taupe)
- Accent/CTA: #8C6A52 (burnished bronze)
- Border/Hairline: #D6CBBF (sand)
- Media: Nail care, builder/gum gel, overlay, male manicure photos (no loud nail art)

## Copy Direction
- Hero headline: "Nail Care, Refined."
- Hero subcopy: "Quietly elevated overlays, builder gel, and tailored manicures designed for lasting natural health."
- Primary CTA: "Book a Consultation"
- Secondary CTA: "Explore Services"
- Services section header: "Signature Care"
- Freestyle add-on: "Prefer not to choose? Select Dealer's Choice Freestyle and let your technician tailor the finish to your nails."

## Booking Flow (3 Steps)
1. Service selection
2. Finish/Add-On selection
3. Time selection
- "Unsure? We'll guide you" escape hatch

## Services Structure
- Primary (most booked): Overlays (builder gel / gum gel), Gel Polish / Natural Manicure
- Featured luxury: Male Manicures (discreet, unhurried)
- Secondary: Press-Ons (with sizing/fulfillment note)
- Deprioritized: Artificial Nails (hide from hero)
- Nail Art Catalog: Filterable by restraint level (Bare/Sheer, Micro-Minimal, Soft French)

## Testimonials
- Section for previous client pictures and videos
- Added only after business owner (Joane Murungi) approves
- Real-time feedback loop: clients share on WhatsApp, Joane approves, then added to site

## Memory Persistence
- This file persists the agent pod configuration
- All decisions, skills, and tools are documented here
- Updated as the project evolves
