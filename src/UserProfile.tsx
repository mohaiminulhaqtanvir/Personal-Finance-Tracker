import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { FirebaseError } from "firebase/app";
import type { User } from "firebase/auth";
import { doc, getDoc, runTransaction } from "firebase/firestore";
import { db } from "./firebase";
import Icon from "./Icon";
import type { copy } from "./language";

interface Profile {
  name: string;
  age: number | null;
  organization: string;
  jobTitle: string;
  employeeId?: string;
  department?: string;
  phone: string;
  address: string;
  photo?: string;
}

const emptyProfile = {
  name: "",
  age: null,
  organization: "",
  jobTitle: "",
  employeeId: "",
  department: "",
  phone: "",
  address: "",
  photo: undefined,
} satisfies Profile;

function isPermissionError(error: unknown) {
  return error instanceof FirebaseError && error.code === "permission-denied";
}

async function preparePhoto(file: File) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 10 * 1024 * 1024) {
    throw new Error("Unsupported photo");
  }
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Photo processing unavailable");
    const size = Math.min(image.width, image.height);
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, (image.width - size) / 2, (image.height - size) / 2, size, size, 0, 0, canvas.width, canvas.height);
    const photo = canvas.toDataURL("image/jpeg", 0.82);
    if (!photo.startsWith("data:image/jpeg;base64,") || photo.length > 120000) throw new Error("Could not encode photo");
    return photo;
  } finally {
    image.close();
  }
}

function Avatar({ name, photo }: { name: string; photo: string | null }) {
  const [failedPhoto, setFailedPhoto] = useState<string | null>(null);
  return <span className="profile-avatar" aria-hidden="true">
    {Array.from(name)[0]?.toUpperCase()}
    {photo && photo !== failedPhoto && <img src={photo} alt="" referrerPolicy="no-referrer" onError={() => setFailedPhoto(photo)} />}
  </span>;
}

function ProfileInformation({ name, photo, email, profile, labels, number }: {
  name: string;
  photo: string | null;
  email: string | null;
  profile: Profile;
  labels: typeof copy.en;
  number: Intl.NumberFormat;
}) {
  const sections = [
    {
      fields: [
        [labels.profileAge, profile.age === null ? "" : number.format(profile.age)],
        [labels.profilePhone, profile.phone],
        [labels.profileAddress, profile.address],
      ],
    },
    {
      heading: labels.profileEmployment,
      fields: [
        [labels.profileEmployeeId, profile.employeeId],
        [labels.profileDepartment, profile.department],
        [labels.profileOrganization, profile.organization],
        [labels.profileJobTitle, profile.jobTitle],
      ],
    },
  ];

  return <>
    <div className="profile-photo-editor profile-info-identity">
      <Avatar name={name} photo={photo} />
      <div><strong>{name}</strong>{email && <p>{email}</p>}</div>
    </div>
    {sections.map(({ heading, fields }) => <section key={heading ?? labels.profileInfo}>
      {heading && <h3>{heading}</h3>}
      <dl className="form-grid profile-form-grid profile-info-fields">
        {fields.map(([label, value]) => <div key={label}>
          <dt>{label}</dt><dd>{value || "—"}</dd>
        </div>)}
      </dl>
    </section>)}
  </>;
}

export default function UserProfile({ user, labels, number, onSaved }: {
  user: User;
  labels: typeof copy.en;
  number: Intl.NumberFormat;
  onSaved: () => void;
}) {
  const profileDoc = useMemo(() => doc(db, "users", user.uid, "settings", "profile"), [user.uid]);
  const [profile, setProfile] = useState<Profile | null>();
  const [loadError, setLoadError] = useState<"profileLoadFailed" | "profilePermissionDenied" | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [removePhoto, setRemovePhoto] = useState(false);
  const [error, setError] = useState<"profileInvalidName" | "profileInvalidAge" | "profileInvalidPhoto" | "profileSaveFailed" | "profilePermissionDenied" | null>(null);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [dialogMode, setDialogMode] = useState<"info" | "edit" | null>(null);
  const dropdownId = useId();
  const dropdown = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    void getDoc(profileDoc).then(snapshot => {
      if (active) setProfile(snapshot.exists() ? snapshot.data() as Profile : null);
    }).catch(error => {
      if (active) setLoadError(isPermissionError(error) ? "profilePermissionDenied" : "profileLoadFailed");
    });
    return () => { active = false; };
  }, [attempt, profileDoc]);

  useEffect(() => {
    if (!dropdownOpen) return;
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !dropdown.current?.contains(event.target)) setDropdownOpen(false);
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [dropdownOpen]);

  useEffect(() => {
    if (dialogMode && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [dialogMode]);

  const name = profile?.name || user.displayName || user.email || labels.user;
  const photo = profile?.photo ?? user.photoURL;
  const defaults = { ...emptyProfile, name: user.displayName ?? "", ...profile };
  const existingProfile = Boolean(profile);

  function openProfile(mode: "info" | "edit") {
    setDropdownOpen(false);
    setRemovePhoto(false);
    setError(null);
    setDialogMode(mode);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || profile === undefined) return;
    setError(null);
    const fields = new FormData(event.currentTarget);
    const ageText = String(fields.get("age") ?? "").trim().replace(/[০-৯]/g, digit => String("০১২৩৪৫৬৭৮৯".indexOf(digit)));
    const age = ageText === "" ? null : Number(ageText);
    const next: Profile = {
      name: String(fields.get("name") ?? "").trim(),
      age,
      organization: String(fields.get("organization") ?? "").trim(),
      jobTitle: String(fields.get("jobTitle") ?? "").trim(),
      employeeId: String(fields.get("employeeId") ?? "").trim(),
      department: String(fields.get("department") ?? "").trim(),
      phone: String(fields.get("phone") ?? "").trim(),
      address: String(fields.get("address") ?? "").trim(),
    };
    if (!next.name) {
      setError("profileInvalidName");
      return;
    }
    if (age !== null && (!/^\d+$/.test(ageText) || age > 150)) {
      setError("profileInvalidAge");
      return;
    }

    const file = fileInput.current?.files?.[0];
    setSaving(true);
    try {
      if (file) {
        try {
          next.photo = await preparePhoto(file);
        } catch {
          setError("profileInvalidPhoto");
          return;
        }
      } else if (removePhoto) {
        next.photo = "";
      }
      const saved = await runTransaction(db, async transaction => {
        const snapshot = await transaction.get(profileDoc);
        const current = snapshot.exists() ? snapshot.data() as Profile : null;
        if (!current) {
          transaction.set(profileDoc, next);
          return next;
        }
        // Apply edits to the latest profile so a save from another tab survives.
        const changes = Object.fromEntries(
          Object.entries(next).filter(([key, value]) => value !== defaults[key as keyof Profile]),
        );
        if (Object.keys(changes).length) transaction.set(profileDoc, changes, { merge: true });
        return { ...current, ...changes };
      });
      setProfile(saved);
      dialog.current?.close();
      onSaved();
    } catch (error) {
      setError(isPermissionError(error) ? "profilePermissionDenied" : "profileSaveFailed");
    } finally {
      setSaving(false);
    }
  }

  return <>
    <div className="profile-dropdown" ref={dropdown}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setDropdownOpen(false); }}
      onKeyDown={event => {
        if (event.key === "Escape" && dropdownOpen) {
          setDropdownOpen(false);
          trigger.current?.focus();
        }
      }}>
      <button type="button" className="profile profile-trigger" ref={trigger} onClick={() => setDropdownOpen(open => !open)}
        aria-label={`${labels.profile} · ${name}`} aria-expanded={dropdownOpen} aria-controls={dropdownId}>
        <Avatar name={name} photo={photo} />
        <span className="profile-identity">
          <strong>{name}</strong>
          <small>{labels.profile}</small>
        </span>
      </button>
      <div className="profile-options" id={dropdownId} hidden={!dropdownOpen}>
        <button type="button" className="text-button" onClick={() => openProfile("info")}>{labels.profileInfo}</button>
        <button type="button" className="text-button" onClick={() => openProfile("edit")}>{labels.editProfile}</button>
      </div>
    </div>

    <dialog className="profile-dialog" ref={dialog} aria-labelledby="profile-title"
      onClose={() => { setDialogMode(null); trigger.current?.focus(); }}
      onCancel={event => { if (saving) event.preventDefault(); }}>
      <div className="dialog-body">
        <div className="dialog-header">
          <h2 id="profile-title">{dialogMode === "edit" ? labels.editProfile : labels.profileInfo}</h2>
          <button className="icon-button" type="button" aria-label={labels.close} disabled={saving} onClick={() => dialog.current?.close()}><Icon name="close" /></button>
        </div>
        {dialogMode && (loadError ? <>
          <p className="alert" role="alert">{labels[loadError]}</p>
          <button className="button secondary" type="button" onClick={() => { setLoadError(null); setAttempt(value => value + 1); }}>{labels.retry}</button>
        </> : profile === undefined ? <p className="profile-pending" role="status">
          <span className="spinner" aria-hidden="true" />{labels.profileLoading}
        </p> : dialogMode === "info" ?
          <ProfileInformation name={name} photo={photo} email={user.email} profile={defaults} labels={labels} number={number} /> :
          <form onSubmit={save}>
            <fieldset disabled={saving}>
              <legend className="sr-only">{labels.editProfile}</legend>
              <div className="profile-photo-editor">
                <Avatar name={name} photo={removePhoto ? null : photo} />
                <div className="profile-photo-fields">
                  <label>{labels.profilePhoto}<input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" onChange={event => {
                    if (event.target.files?.length) setRemovePhoto(false);
                  }} /></label>
                  {photo && !removePhoto && <button className="text-button" type="button" onClick={() => {
                    if (fileInput.current) fileInput.current.value = "";
                    setRemovePhoto(true);
                  }}>{labels.removePhoto}</button>}
                </div>
              </div>
              <div className="form-grid profile-form-grid">
                <label>{labels.profileName}<input name="name" defaultValue={defaults.name} autoComplete="name" required maxLength={100} /></label>
                <label>{labels.profileAge}<input name="age" defaultValue={defaults.age ?? ""} inputMode="numeric" maxLength={3} /></label>
                <label>{labels.profilePhone}<input name="phone" type="tel" defaultValue={defaults.phone} autoComplete="tel" maxLength={40} /></label>
                {user.email && <label>{labels.profileEmail}<input type="email" value={user.email} readOnly /></label>}
                <label className="wide">{labels.profileAddress}<textarea name="address" defaultValue={defaults.address} autoComplete="street-address" rows={2} maxLength={300} /></label>
              </div>
              <fieldset className="profile-employment">
                <legend>{labels.profileEmployment}</legend>
                <div className="form-grid profile-form-grid">
                  <label>{labels.profileEmployeeId}<input name="employeeId" defaultValue={defaults.employeeId} maxLength={60} /></label>
                  <label>{labels.profileDepartment}<input name="department" defaultValue={defaults.department} maxLength={120} /></label>
                  <label>{labels.profileOrganization}<input name="organization" defaultValue={defaults.organization} autoComplete="organization" maxLength={120} /></label>
                  <label>{labels.profileJobTitle}<input name="jobTitle" defaultValue={defaults.jobTitle} autoComplete="organization-title" maxLength={120} /></label>
                </div>
              </fieldset>
            </fieldset>
            {error && <p className="alert" role="alert">{labels[error]}</p>}
            <div className="dialog-actions">
              <button className="button secondary" type="button" disabled={saving} onClick={() => dialog.current?.close()}>{labels.cancel}</button>
              <button className="button primary" type="submit" disabled={saving} aria-busy={saving}>
                {saving && <span className="spinner" aria-hidden="true" />}
                {saving ? labels.saving : existingProfile ? labels.updateProfile : labels.saveProfile}
              </button>
            </div>
          </form>)}
      </div>
    </dialog>
  </>;
}
