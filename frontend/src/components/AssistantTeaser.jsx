import { ChatCircleDots, Lightning, Lock, Sparkle, User, Robot, Wrench, SignIn } from "@phosphor-icons/react";

// Example AI interactions shown to guests so they can see what the Assistant does
// before signing in. These are static illustrative samples (not live calls).
const CHAT_EXAMPLES = [
  {
    q: "What carb should I run on a Predator 212 Hemi for trail riding?",
    a: "For a trail-focused 212 Hemi, a Mikuni VM22 (22mm) is the sweet spot — strong low/mid throttle response without bogging on hills. Pair it with a #102.5–105 main jet at sea level, and step down ~2 sizes per 3,000 ft of elevation. Keep the stock-style intake angle so the float bowl stays level on inclines.",
    tags: ["carburetion", "jetting", "trail"],
  },
  {
    q: "Will an ARC billet rod fit a stock 6.5 clone crank?",
    a: "Yes — ARC's 4340 billet rod for the 212/clone uses the stock journal diameter and wrist-pin size, so it drops onto a stock crank. It's rated well past stock RPM, but if you're spinning over ~6,500 RPM also upgrade to a billet flywheel and a stud kit for the head.",
    tags: ["compatibility", "rotating assembly"],
  },
  {
    q: "Estimate HP for a 212 with a Stage 2 cam, 18lb springs and a 26mm carb.",
    a: "That combo typically lands around 11–13 HP at the crank (up from ~6.5 stock), peaking near 5,500–6,000 RPM. To realize it, confirm valve-to-piston clearance with the bigger cam and run a billet rod for safety at those RPMs.",
    tags: ["dyno estimate", "stage kit"],
  },
];

export default function AssistantTeaser({ variant = "chat", onSignIn }) {
  if (variant === "profile") {
    return (
      <div className="flex-1 overflow-auto flex items-center justify-center p-6">
        <div className="max-w-md w-full text-center border border-zinc-800 bg-zinc-950 rounded-sm p-8" data-testid="profile-teaser">
          <div className="inline-flex h-14 w-14 items-center justify-center rounded-sm bg-[#c5ff00]/10 border border-[#c5ff00]/40 mb-4">
            <User size={26} weight="fill" className="text-[#c5ff00]" />
          </div>
          <h2 className="display text-3xl font-black tracking-tight">Build your rider profile</h2>
          <p className="text-zinc-400 text-sm mt-2 mb-6">
            Create a free account to set up your builder identity, save & publish builds, and follow other riders.
          </p>
          <button data-testid="teaser-signin-btn" onClick={onSignIn}
            className="w-full inline-flex items-center justify-center gap-2 bg-[#c5ff00] hover:bg-[#d4ff3a] text-black font-bold py-2.5 rounded-sm transition-colors">
            <SignIn size={16} weight="bold" /> Sign in / Create account
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-auto">
      <div className="border-b border-zinc-800 bg-zinc-950 px-6 py-4 flex items-center gap-3 sticky top-0 z-10">
        <ChatCircleDots size={20} weight="fill" className="text-[#c5ff00]" />
        <div>
          <div className="data-label text-zinc-500">AI BUILD ASSISTANT</div>
          <div className="text-xl font-bold tracking-tight">See what it can do</div>
        </div>
      </div>

      <div className="max-w-3xl mx-auto p-6">
        <div className="flex items-center gap-2 mb-5 px-3 py-2 border border-[#c5ff00]/40 bg-[#c5ff00]/[0.06] rounded-sm">
          <Lightning size={14} weight="fill" className="text-[#ffd60a]" />
          <span className="mono text-[11px] text-zinc-300">
            Ask anything about small-engine builds — jetting, compatibility, dyno estimates & part selection.
          </span>
        </div>

        {/* Example conversation cards */}
        <div className="space-y-4" data-testid="assistant-examples">
          {CHAT_EXAMPLES.map((ex, i) => (
            <div key={i} className="border border-zinc-800 bg-zinc-950 rounded-sm overflow-hidden">
              {/* user question */}
              <div className="flex items-start gap-3 p-4 border-b border-zinc-800/80 bg-zinc-900/40">
                <div className="h-7 w-7 rounded-sm bg-zinc-800 flex items-center justify-center flex-shrink-0">
                  <User size={14} className="text-zinc-400" />
                </div>
                <p className="text-sm text-zinc-200 leading-relaxed">{ex.q}</p>
              </div>
              {/* AI answer */}
              <div className="flex items-start gap-3 p-4">
                <div className="h-7 w-7 rounded-sm bg-[#c5ff00]/15 border border-[#c5ff00]/40 flex items-center justify-center flex-shrink-0">
                  <Robot size={14} weight="fill" className="text-[#c5ff00]" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm text-zinc-300 leading-relaxed">{ex.a}</p>
                  <div className="flex flex-wrap gap-1.5 mt-3">
                    {ex.tags.map((t) => (
                      <span key={t} className="text-[9px] mono uppercase px-1.5 py-0.5 border border-zinc-700 text-zinc-400 rounded-sm flex items-center gap-1">
                        <Wrench size={8} /> {t}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Locked CTA */}
        <div className="mt-6 relative border border-[#c5ff00]/40 bg-gradient-to-b from-[#c5ff00]/[0.08] to-transparent rounded-sm p-6 text-center">
          <div className="inline-flex h-12 w-12 items-center justify-center rounded-sm bg-zinc-900 border border-zinc-700 mb-3">
            <Lock size={20} className="text-[#c5ff00]" />
          </div>
          <h3 className="display text-2xl font-black tracking-tight flex items-center justify-center gap-2">
            <Sparkle size={20} weight="fill" className="text-[#ffd60a]" /> Chat with the Assistant
          </h3>
          <p className="text-zinc-400 text-sm mt-1 mb-4">
            Sign in to ask your own questions and get tailored build advice for free.
          </p>
          <button data-testid="teaser-signin-btn" onClick={onSignIn}
            className="inline-flex items-center justify-center gap-2 bg-[#c5ff00] hover:bg-[#d4ff3a] text-black font-bold px-6 py-2.5 rounded-sm transition-colors">
            <SignIn size={16} weight="bold" /> Sign in to chat
          </button>
        </div>
      </div>
    </div>
  );
}
