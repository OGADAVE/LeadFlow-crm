import { useState } from 'react';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { X, UploadCloud, Loader2 } from 'lucide-react';
import { db } from '../../lib/firebase';
import { useAuth } from '../../context/AuthContext';
import { uploadImageToCloudinary } from '../../lib/cloudinary';

export default function PropertyForm({ onDone }) {
  const { profile } = useAuth();
  const [form, setForm] = useState({ name: '', location: '', priceFrom: '', priceTo: '', brochureUrl: '' });
  const [imageUrls, setImageUrls] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [saving, setSaving] = useState(false);

  async function handleImageSelect(e) {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setUploading(true);
    setUploadError('');

    try {
      // Upload sequentially rather than in parallel — keeps this simple and
      // avoids hammering Cloudinary's unsigned-upload rate limits if someone
      // selects a big batch of photos at once.
      const uploaded = [];
      for (const file of files) {
        const url = await uploadImageToCloudinary(file);
        uploaded.push(url);
      }
      setImageUrls((prev) => [...prev, ...uploaded]);
    } catch (err) {
      setUploadError(err.message || 'Image upload failed. Try again.');
    } finally {
      setUploading(false);
      e.target.value = ''; // allow re-selecting the same file if needed
    }
  }

  function removeImage(url) {
    setImageUrls((prev) => prev.filter((u) => u !== url));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (!profile?.companyId) return;
    setSaving(true);

    await addDoc(collection(db, 'companies', profile.companyId, 'properties'), {
      name: form.name,
      location: form.location,
      priceFrom: form.priceFrom ? Number(form.priceFrom) : null,
      priceTo: form.priceTo ? Number(form.priceTo) : null,
      brochureUrl: form.brochureUrl,
      imageUrls,
      status: 'available',
      createdAt: serverTimestamp()
    });

    setSaving(false);
    onDone?.();
  }

  return (
    <form onSubmit={handleSubmit} className="border border-border bg-card rounded-xl p-6 space-y-4">
      <div>
        <label className="text-xs text-subtle uppercase tracking-wide block mb-2">Property Name</label>
        <input
          required
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          className="w-full bg-navy border border-border rounded-lg px-3 py-2 text-sm text-ink focus:border-brand outline-none"
          placeholder="Everstead Estate II"
        />
      </div>
      <div>
        <label className="text-xs text-subtle uppercase tracking-wide block mb-2">Location</label>
        <input
          required
          value={form.location}
          onChange={(e) => setForm({ ...form, location: e.target.value })}
          className="w-full bg-navy border border-border rounded-lg px-3 py-2 text-sm text-ink focus:border-brand outline-none"
          placeholder="Gwarinpa, Abuja"
        />
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className="text-xs text-subtle uppercase tracking-wide block mb-2">Price From (₦)</label>
          <input
            type="number"
            value={form.priceFrom}
            onChange={(e) => setForm({ ...form, priceFrom: e.target.value })}
            className="w-full bg-navy border border-border rounded-lg px-3 py-2 text-sm text-ink focus:border-brand outline-none"
          />
        </div>
        <div>
          <label className="text-xs text-subtle uppercase tracking-wide block mb-2">Price To (₦)</label>
          <input
            type="number"
            value={form.priceTo}
            onChange={(e) => setForm({ ...form, priceTo: e.target.value })}
            className="w-full bg-navy border border-border rounded-lg px-3 py-2 text-sm text-ink focus:border-brand outline-none"
          />
        </div>
      </div>

      <div>
        <label className="text-xs text-subtle uppercase tracking-wide block mb-2">Photos</label>
        <label className="flex items-center justify-center gap-2 border border-dashed border-border rounded-lg py-6 cursor-pointer hover:border-brand transition-colors">
          {uploading ? (
            <Loader2 size={18} className="text-subtle animate-spin" />
          ) : (
            <UploadCloud size={18} className="text-subtle" />
          )}
          <span className="text-sm text-subtle">{uploading ? 'Uploading…' : 'Click to choose photos (you can select several)'}</span>
          <input type="file" accept="image/*" multiple onChange={handleImageSelect} disabled={uploading} className="hidden" />
        </label>
        {uploadError && <p className="text-danger text-xs mt-2">{uploadError}</p>}

        {imageUrls.length > 0 && (
          <div className="grid grid-cols-4 gap-2 mt-3">
            {imageUrls.map((url) => (
              <div key={url} className="relative group">
                <img src={url} alt="" className="w-full h-20 object-cover rounded-lg border border-border" />
                <button
                  type="button"
                  onClick={() => removeImage(url)}
                  className="absolute top-1 right-1 bg-black/60 rounded-full p-0.5 opacity-0 group-hover:opacity-100 transition-opacity"
                >
                  <X size={12} className="text-white" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div>
        <label className="text-xs text-subtle uppercase tracking-wide block mb-2">Brochure URL</label>
        <input
          value={form.brochureUrl}
          onChange={(e) => setForm({ ...form, brochureUrl: e.target.value })}
          className="w-full bg-navy border border-border rounded-lg px-3 py-2 text-sm text-ink focus:border-brand outline-none"
          placeholder="Paste a PDF link (Cloudinary raw upload not wired up yet — images only)"
        />
      </div>

      <button
        type="submit"
        disabled={saving || uploading}
        className="w-full bg-brand-gradient text-white text-sm py-2.5 rounded-lg font-medium mt-2 hover:opacity-90 transition-colors disabled:opacity-50"
      >
        {saving ? 'Saving…' : 'Add property'}
      </button>
    </form>
  );
}
