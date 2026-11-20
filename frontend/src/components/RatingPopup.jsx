import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Star, X, CheckCircle } from "@phosphor-icons/react";

const RATING_STORAGE_KEY = "engine_db_rated";
const RATING_DELAY_MS = 10 * 60 * 1000; // 10 minutes

export default function RatingPopup() {
  const [show, setShow] = useState(false);
  const [stars, setStars] = useState(0);
  const [hover, setHover] = useState(0);
  const [review, setReview] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    if (localStorage.getItem(RATING_STORAGE_KEY)) return;
    const t = setTimeout(() => setShow(true), RATING_DELAY_MS);
    return () => clearTimeout(t);
  }, []);

  const dismiss = () => {
    localStorage.setItem(RATING_STORAGE_KEY, "dismissed");
    setShow(false);
  };

  const submit = async () => {
    if (stars < 1) return;
    setSending(true);
    try {
      await api.submitRating({ stars, review: review.trim() });
      localStorage.setItem(RATING_STORAGE_KEY, "submitted");
      setSent(true);
      setTimeout(() => setShow(false), 2000);
    } catch (e) {
      // ignore — let them retry or dismiss
    } finally {
      setSending(false);
    }
  };

  if (!show) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-6" onClick={dismiss}>
      <div className="bg-zinc-950 border border-zinc-700 rounded-sm max-w-md w-full p-6" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between mb-4">
          <div>
            <div className="data-label text-[#c5ff00]">QUICK FEEDBACK</div>
            <h3 className="text-xl font-bold tracking-tight mt-1" style={{ fontFamily: "Chivo" }}>How's it going so far?</h3>
          </div>
          <button onClick={dismiss} className="text-zinc-500 hover:text-white" data-testid="rating-close-btn">
            <X size={18} />
          </button>
        </div>

        {sent ? (
          <div className="text-center py-6">
            <CheckCircle size={36} weight="fill" className="text-emerald-400 mx-auto mb-2" />
            <div className="text-emerald-200">Thanks for the feedback!</div>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2 mb-4">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  data-testid={`rating-star-${n}`}
                  onClick={() => setStars(n)}
                  onMouseEnter={() => setHover(n)}
                  onMouseLeave={() => setHover(0)}
                  className="transition-transform hover:scale-110"
                >
                  <Star
                    size={36}
                    weight={(hover || stars) >= n ? "fill" : "regular"}
                    className={(hover || stars) >= n ? "text-yellow-400" : "text-zinc-700"}
                  />
                </button>
              ))}
            </div>

            <label className="data-label text-zinc-500 block mb-1">REVIEW · MAX 200 CHARS</label>
            <textarea
              data-testid="rating-review-textarea"
              value={review}
              onChange={(e) => setReview(e.target.value.slice(0, 200))}
              placeholder="What's working, what's not?"
              rows={3}
              className="w-full bg-zinc-900 border border-zinc-800 focus:border-[#c5ff00] px-3 py-2 text-sm outline-none rounded-sm resize-none"
            />
            <div className="text-right text-xs mono text-zinc-500 mt-1">{review.length} / 200</div>

            <div className="flex gap-2 mt-4">
              <button onClick={dismiss} className="flex-1 border border-zinc-700 hover:bg-zinc-800 text-zinc-300 py-2 rounded-sm text-sm" data-testid="rating-skip-btn">
                Skip
              </button>
              <button
                data-testid="rating-submit-btn"
                onClick={submit}
                disabled={sending || stars < 1}
                className="flex-1 bg-[#c5ff00] hover:bg-[#d4ff3a] disabled:opacity-60 text-black py-2 rounded-sm text-sm font-medium"
              >
                {sending ? <span className="ticker mono">SENDING…</span> : "Submit"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
