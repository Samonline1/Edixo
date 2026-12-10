import { Link } from 'react-router-dom';
import { PlaySquare, Edit3, FolderOpen, Sparkles } from 'lucide-react';

export default function Home() {
  return (
    <div className="min-h-screen bg-[#121212] text-white p-10 font-sans">
      <div className="max-w-6xl mx-auto">
        <h1 className="text-4xl font-bold mb-2">Creator Tools</h1>
        <p className="text-neutral-400 mb-10">Select a tool to get started.</p>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {/* App 1: Video Manager */}
          <Link to="/video-manager" className="block group">
            <div className="bg-[#1e1e1e] border border-white/10 rounded-2xl p-6 transition-all duration-300 hover:bg-[#2a2a2a] hover:border-yt-red/50 hover:shadow-[0_0_20px_rgba(255,0,0,0.1)] h-full flex flex-col">
              <div className="w-12 h-12 rounded-xl bg-yt-red/10 text-yt-red flex items-center justify-center mb-6 group-hover:scale-110 transition-transform">
                <PlaySquare size={24} />
              </div>
              <h2 className="text-xl font-bold mb-2 text-white">StreamCraft</h2>
              <p className="text-sm text-neutral-400 flex-grow">
                Manage, tag, and instantly preview YouTube videos in a sleek split-screen interface without leaving the app.
              </p>
            </div>
          </Link>

          {/* App 2: Clip Editor */}
          <Link to="/clip-editor" className="block group">
            <div className="bg-[#1e1e1e] border border-white/10 rounded-2xl p-6 transition-all duration-300 hover:bg-[#2a2a2a] hover:border-blue-500/50 hover:shadow-[0_0_20px_rgba(59,130,246,0.1)] h-full flex flex-col">
              <div className="w-12 h-12 rounded-xl bg-blue-500/10 text-blue-400 flex items-center justify-center mb-6 group-hover:scale-110 transition-transform">
                <Edit3 size={24} />
              </div>
              <h2 className="text-xl font-bold mb-2 text-white">ClipEditor</h2>
              <p className="text-sm text-neutral-400 flex-grow">
                Create and manage precise video clips and loops from YouTube URLs, organized into projects.
              </p>
            </div>
          </Link>

          {/* App 3: Asset Vault */}
          <Link to="/asset-vault" className="block group">
            <div className="bg-[#1e1e1e] border border-white/10 rounded-2xl p-6 transition-all duration-300 hover:bg-[#2a2a2a] hover:border-green-500/50 hover:shadow-[0_0_20px_rgba(34,197,94,0.1)] h-full flex flex-col">
              <div className="w-12 h-12 rounded-xl bg-green-500/10 text-green-400 flex items-center justify-center mb-6 group-hover:scale-110 transition-transform">
                <FolderOpen size={24} />
              </div>
              <h2 className="text-xl font-bold mb-2 text-white">Asset Vault</h2>
              <p className="text-sm text-neutral-400 flex-grow">
                Organize videos, photos, and articles into folders. Search and browse everything in one place.
              </p>
            </div>
          </Link>

          {/* App 4: Sequence Studio */}
          <Link to="/sequence-studio" className="block group">
            <div className="bg-[#1e1e1e] border border-white/10 rounded-2xl p-6 transition-all duration-300 hover:bg-[#2a2a2a] hover:border-purple-500/50 hover:shadow-[0_0_20px_rgba(168,85,247,0.1)] h-full flex flex-col">
              <div className="w-12 h-12 rounded-xl bg-purple-500/10 text-purple-400 flex items-center justify-center mb-6 group-hover:scale-110 transition-transform">
                <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="5 3 19 12 5 21 5 3"></polygon></svg>
              </div>
              <h2 className="text-xl font-bold mb-2 text-white">Sequence Studio</h2>
              <p className="text-sm text-neutral-400 flex-grow">
                Synchronize your saved clips and assets to a master audio track with a precise timeline.
              </p>
            </div>
          </Link>

          {/* App 5: Shorts Maker */}
          <Link to="/shorts-maker" className="block group">
            <div className="bg-[#1e1e1e] border border-white/10 rounded-2xl p-6 transition-all duration-300 hover:bg-[#2a2a2a] hover:border-pink-500/50 hover:shadow-[0_0_20px_rgba(236,72,153,0.1)] h-full flex flex-col">
              <div className="w-12 h-12 rounded-xl bg-pink-500/10 text-pink-400 flex items-center justify-center mb-6 group-hover:scale-110 transition-transform">
                <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="5" y="2" width="14" height="20" rx="2" ry="2"></rect>
                  <line x1="5" y1="12" x2="19" y2="12"></line>
                </svg>
              </div>
              <h2 className="text-xl font-bold mb-2 text-white">Shorts Maker</h2>
              <p className="text-sm text-neutral-400 flex-grow">
                Create engaging vertical split-screen videos mapped to audio.
              </p>
            </div>
          </Link>

          {/* App 6: Audience Intelligence */}
          <Link to="/audience-intelligence" className="block group">
            <div className="bg-[#1e1e1e] border border-white/10 rounded-2xl p-6 transition-all duration-300 hover:bg-[#2a2a2a] hover:border-red-500/50 hover:shadow-[0_0_20px_rgba(255,0,0,0.12)] h-full flex flex-col">
              <div className="w-12 h-12 rounded-xl bg-red-600/15 text-red-500 flex items-center justify-center mb-6 group-hover:scale-110 transition-transform">
                <Sparkles size={24} />
              </div>
              <h2 className="text-xl font-bold mb-2 text-white">Audience Intelligence</h2>
              <p className="text-sm text-neutral-400 flex-grow">
                Research YouTube comments with Monid &amp; Groq AI to uncover topics, questions, and follow-up video ideas.
              </p>
            </div>
          </Link>
        </div>
      </div>
    </div>
  );
}
