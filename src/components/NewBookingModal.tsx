import React, { useEffect, useState } from 'react';
import { 
  X, 
  Calendar, 
  Clock, 
  User, 
  Scissors, 
  Check, 
  MessageSquare, 
  Phone, 
  Sparkles,
  DollarSign
} from 'lucide-react';
import { useSalon } from '../context/SalonContext';

const pad2 = (n: number) => String(n).padStart(2, '0');
const toDateInput = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const todayInput = () => toDateInput(new Date());

const TIME_SLOTS = [
  '09:00', '09:45', '10:30', '11:15', '12:00',
  '13:00', '13:45', '14:30', '15:15', '16:00',
  '16:45', '17:30', '18:15', '19:00'
];
const CLOSING_TIME = '19:00';

// If the shop is already closed, default to tomorrow instead of a past slot.
const defaultBookingDate = () => {
  const now = new Date();
  const hhmm = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
  if (hhmm >= CLOSING_TIME) {
    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);
    return toDateInput(tomorrow);
  }
  return toDateInput(now);
};

const defaultBookingTime = (date: string) => {
  if (date !== todayInput()) return TIME_SLOTS[0];
  const now = new Date();
  const hhmm = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
  return TIME_SLOTS.find((slot) => slot > hhmm) ?? TIME_SLOTS[TIME_SLOTS.length - 1];
};

const formatSlot = (slot: string) => {
  const [h, m] = slot.split(':').map(Number);
  const suffix = h < 12 ? 'AM' : 'PM';
  return `${h % 12 || 12}:${pad2(m)} ${suffix}`;
};

export const NewBookingModal: React.FC = () => {
  const { 
    isBookingModalOpen, 
    setIsBookingModalOpen, 
    clients, 
    barbers, 
    services, 
    appointments,
    shop,
    addAppointment,
    addClient,
    addToast
  } = useSalon();

  const [isNewClient, setIsNewClient] = useState(false);
  const [selectedClientId, setSelectedClientId] = useState(clients[0]?.id || '');
  const [newClientName, setNewClientName] = useState('');
  const [newClientPhone, setNewClientPhone] = useState('');
  const [newClientEmail, setNewClientEmail] = useState('');

  const [selectedBarberId, setSelectedBarberId] = useState(barbers[0]?.id || '');
  const [selectedServiceId, setSelectedServiceId] = useState(services[0]?.id || '');
  const [bookingDate, setBookingDate] = useState(() => defaultBookingDate());
  const [bookingTime, setBookingTime] = useState(() => defaultBookingTime(defaultBookingDate()));
  const [notes, setNotes] = useState('');
  const [enableSmsReminder, setEnableSmsReminder] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Reset only when the modal opens; live database updates must not wipe the form.
  useEffect(() => {
    if (!isBookingModalOpen) return;
    const date = defaultBookingDate();
    setBookingDate(date);
    setBookingTime(defaultBookingTime(date));
    setIsNewClient(false);
    setSelectedClientId(clients[0]?.id || '');
    setSelectedBarberId(barbers[0]?.id || '');
    setSelectedServiceId(services[0]?.id || '');
    setNewClientName('');
    setNewClientPhone('');
    setNewClientEmail('');
    setNotes('');
    setEnableSmsReminder(true);
    setIsSubmitting(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isBookingModalOpen]);

  if (!isBookingModalOpen) return null;

  const selectedBarber = barbers.find((b) => b.id === selectedBarberId) || barbers[0];
  const selectedService = services.find((s) => s.id === selectedServiceId) || services[0];
  const existingClient = clients.find((c) => c.id === selectedClientId);

  const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const bookingDayName = dayNames[new Date(bookingDate + 'T12:00:00').getDay()];
  const barberShift = selectedBarber?.shifts?.find((s) => s.dayOfWeek === bookingDayName);
  const activeBreak = barberShift?.breaks?.find((b) => bookingTime >= b.startTime && bookingTime < b.endTime);

  const timeSlots = TIME_SLOTS;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    if (!selectedBarber || !selectedService) {
      addToast({
        type: 'info',
        title: 'Setup incomplete',
        message: 'Add at least one barber and one service before creating a booking.'
      });
      return;
    }

    if (bookingDate < todayInput()) {
      addToast({
        type: 'info',
        title: 'Date is in the past',
        message: 'Choose today or a later date.'
      });
      return;
    }

    if (!isNewClient && !existingClient) {
      addToast({
        type: 'info',
        title: 'No customer selected',
        message: 'Choose an existing customer or register a new one.'
      });
      return;
    }

    const toMinutes = (time: string) => {
      const [h, m] = time.split(':').map(Number);
      return h * 60 + m;
    };
    const newStart = toMinutes(bookingTime);
    const newEnd = newStart + selectedService.durationMinutes;

    const clash = appointments.some((a) => {
      if (a.barberId !== selectedBarber.id || a.date !== bookingDate) return false;
      if (['completed', 'cancelled', 'no_show'].includes(a.status)) return false;
      const existingStart = toMinutes(a.time);
      const existingEnd = existingStart + (a.durationMinutes || 0);
      return existingStart < newEnd && newStart < existingEnd;
    });
    if (clash) {
      addToast({
        type: 'info',
        title: 'Chair already booked',
        message: `${selectedBarber.name} already has an overlapping booking around ${formatSlot(bookingTime)} on ${bookingDate}.`
      });
      return;
    }

    setIsSubmitting(true);
    try {
      let clientId = selectedClientId;
      let clientName = existingClient?.name || '';
      let clientPhone = existingClient?.phone || '';
      let clientAvatar = existingClient?.avatarUrl || '';

      if (isNewClient) {
        const name = newClientName.trim();
        const phone = newClientPhone.trim();
        if (!name || !phone) {
          addToast({
            type: 'info',
            title: 'Customer details missing',
            message: 'A name and phone number are required for a new customer.'
          });
          return;
        }

        const created = await addClient({
          name,
          phone,
          email: newClientEmail.trim(),
          avatarUrl: '',
          preferredBarberId: selectedBarber.id,
          stylePreferences: {
            hairStyle: '',
            guardSides: '',
            topLength: '',
            beardStyle: '',
            hairType: '',
            sensitivities: ''
          },
          reminderPreferences: {
            sms: enableSmsReminder,
            whatsapp: false,
            email: false,
            hoursNotice: 24
          }
        });

        if (!created) return;
        clientId = created.id;
        clientName = created.name;
        clientPhone = created.phone;
        clientAvatar = created.avatarUrl;
      }

      const saved = await addAppointment(
        {
          clientId,
          clientName,
          clientAvatar,
          clientPhone,
          barberId: selectedBarber.id,
          barberName: selectedBarber.name,
          chairNumber: selectedBarber.chairNumber,
          serviceId: selectedService.id,
          serviceName: selectedService.name,
          price: selectedService.price,
          date: bookingDate,
          time: bookingTime,
          durationMinutes: selectedService.durationMinutes,
          status: 'scheduled',
          notes: notes.trim() || undefined
        },
        { reminderEnabled: enableSmsReminder }
      );

      if (saved) setIsBookingModalOpen(false);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs animate-in fade-in duration-200">
      <div 
        className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-black text-white flex items-center justify-center">
              <Scissors className="w-4 h-4" />
            </div>
            <div className="flex flex-col">
              <h2 className="text-base font-bold text-slate-900">New Appointment Booking</h2>
              <span className="text-[11px] text-slate-400">{shop?.name || 'Barber Studio'}</span>
            </div>
          </div>
          <button
            onClick={() => setIsBookingModalOpen(false)}
            className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-slate-200 text-slate-400 hover:text-slate-600 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Form */}
        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto flex flex-col gap-5">
          
          {/* Client Selection */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-900">Customer</label>
              <button
                type="button"
                onClick={() => setIsNewClient(!isNewClient)}
                className="text-xs font-semibold text-slate-600 hover:text-black underline"
              >
                {isNewClient ? '← Select existing client' : '+ Register new client'}
              </button>
            </div>

            {isNewClient ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3.5 bg-slate-50 rounded-2xl border border-slate-200">
                <div className="col-span-2">
                  <label className="text-[11px] font-semibold text-slate-600 block mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    value={newClientName}
                    onChange={(e) => setNewClientName(e.target.value)}
                    placeholder="e.g. Julian Hayes"
                    className="w-full text-xs px-3 py-2 bg-white border border-slate-200 rounded-xl focus:border-black outline-hidden"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-600 block mb-1">Phone (WhatsApp Reminders)</label>
                  <input
                    type="tel"
                    required
                    value={newClientPhone}
                    onChange={(e) => setNewClientPhone(e.target.value)}
                    placeholder="+1 (305) 555-0100"
                    className="w-full text-xs px-3 py-2 bg-white border border-slate-200 rounded-xl focus:border-black outline-hidden"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-600 block mb-1">Email</label>
                  <input
                    type="email"
                    value={newClientEmail}
                    onChange={(e) => setNewClientEmail(e.target.value)}
                    placeholder="julian@example.com"
                    className="w-full text-xs px-3 py-2 bg-white border border-slate-200 rounded-xl focus:border-black outline-hidden"
                  />
                </div>
              </div>
            ) : (
              <select
                value={selectedClientId}
                onChange={(e) => setSelectedClientId(e.target.value)}
                className="w-full text-xs px-3 py-2.5 bg-white border border-slate-200 rounded-xl focus:border-black outline-hidden font-medium"
              >
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} · {c.phone} ({c.loyaltyTier})
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Barber & Chair Selection */}
          <div className="flex flex-col gap-2">
            <label className="text-xs font-bold text-slate-900">Select Barber & Chair</label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {barbers.map((b) => (
                <button
                  type="button"
                  key={b.id}
                  onClick={() => setSelectedBarberId(b.id)}
                  className={`p-2.5 rounded-xl border text-left flex items-center gap-2.5 transition-all ${
                    selectedBarberId === b.id
                      ? 'border-black bg-slate-900 text-white shadow-xs'
                      : 'border-slate-200 hover:border-slate-300 bg-white text-slate-800'
                  }`}
                >
                  <img
                    src={b.avatarUrl}
                    alt={b.name}
                    className="w-8 h-8 rounded-lg object-cover ring-1 ring-white/20"
                    onError={(e) => {
                      (e.target as HTMLImageElement).src =
                        `https://ui-avatars.com/api/?name=${encodeURIComponent(b.name || '?')}&background=161618&color=ffffff&size=100`;
                    }}
                  />
                  <div className="flex flex-col truncate">
                    <span className="text-xs font-bold truncate">{b.name}</span>
                    <span className={`text-[10px] ${selectedBarberId === b.id ? 'text-slate-300' : 'text-slate-400'}`}>
                      Chair #{b.chairNumber}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Service Selection */}
          <div className="flex flex-col gap-2">
            <label className="text-xs font-bold text-slate-900">Grooming Service</label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {services.map((s) => (
                <div
                  key={s.id}
                  onClick={() => setSelectedServiceId(s.id)}
                  className={`p-3 rounded-xl border cursor-pointer transition-all flex flex-col justify-between ${
                    selectedServiceId === s.id
                      ? 'border-black bg-slate-50 ring-1 ring-black'
                      : 'border-slate-200 hover:border-slate-300 bg-white'
                  }`}
                >
                  <div className="flex items-start justify-between">
                    <span className="text-xs font-bold text-slate-900">{s.name}</span>
                    <span className="text-xs font-bold font-mono text-slate-900">${s.price}</span>
                  </div>
                  <div className="flex items-center gap-2 mt-1.5 text-[11px] text-slate-400 font-mono">
                    <Clock className="w-3 h-3" />
                    <span>{s.durationMinutes} mins</span>
                    {s.popular && (
                      <span className="text-amber-700 bg-amber-50 px-1.5 py-0.2 rounded text-[10px] font-semibold">
                        Popular
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Date & Time Slot Picker */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-bold text-slate-900 block mb-1.5">Date</label>
              <input
                type="date"
                value={bookingDate}
                min={todayInput()}
                onChange={(e) => setBookingDate(e.target.value)}
                className="w-full text-xs px-3 py-2 bg-white border border-slate-200 rounded-xl focus:border-black outline-hidden"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-slate-900 block mb-1.5">Time Slot</label>
              <select
                value={bookingTime}
                onChange={(e) => setBookingTime(e.target.value)}
                className="w-full text-xs px-3 py-2 bg-white border border-slate-200 rounded-xl focus:border-black outline-hidden font-mono"
              >
                {timeSlots.map((slot) => (
                  <option key={slot} value={slot}>
                    {formatSlot(slot)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Barber Shift Schedule & Break Conflict Callout */}
          {barberShift && (
            <div className={`p-3 rounded-2xl border text-xs flex items-start gap-2.5 ${
              !barberShift.isWorking
                ? 'bg-rose-50 border-rose-200 text-rose-800'
                : activeBreak
                ? 'bg-amber-50 border-amber-200 text-amber-800'
                : 'bg-slate-50 border-slate-200 text-slate-600'
            }`}>
              <Clock className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="flex flex-col">
                <span className="font-bold">
                  {selectedBarber.name}'s Shift ({bookingDayName}):
                </span>
                {!barberShift.isWorking ? (
                  <span>Scheduled as Day Off. Barber may not be available.</span>
                ) : (
                  <span>
                    Working hours: {barberShift.startTime} - {barberShift.endTime}
                    {barberShift.breaks.length > 0 && ` · Breaks: ${barberShift.breaks.map(b => `${b.label} (${b.startTime}-${b.endTime})`).join(', ')}`}
                  </span>
                )}
                {activeBreak && (
                  <span className="font-semibold text-amber-900 mt-1">
                    ⚠️ Note: Selected time ({bookingTime}) overlaps with {activeBreak.label} ({activeBreak.startTime} - {activeBreak.endTime}).
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Notes */}
          <div>
            <label className="text-xs font-bold text-slate-900 block mb-1">Styling Notes & Requests</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Skin fade with razor finish, sensitive scalp..."
              className="w-full text-xs px-3 py-2 bg-white border border-slate-200 rounded-xl focus:border-black outline-hidden"
            />
          </div>

          {/* Automated Reminder Opt-in */}
          <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <MessageSquare className="w-4 h-4 text-blue-600" />
              <div className="flex flex-col">
                <span className="text-xs font-bold text-slate-900">
                  Automated Appointment Reminders
                </span>
                <span className="text-[11px] text-slate-500">
                  Sends a WhatsApp confirmation now, or opens WhatsApp with the message ready if the API is not configured.
                </span>
              </div>
            </div>
            <input
              type="checkbox"
              checked={enableSmsReminder}
              onChange={(e) => setEnableSmsReminder(e.target.checked)}
              className="w-4 h-4 accent-black rounded cursor-pointer"
            />
          </div>

          {/* Action Buttons */}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setIsBookingModalOpen(false)}
              className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-6 py-2.5 bg-black text-white text-xs font-bold rounded-xl hover:bg-slate-800 disabled:bg-slate-400 disabled:cursor-not-allowed transition-colors shadow-xs flex items-center gap-2"
            >
              <span>{isSubmitting ? 'Saving…' : 'Confirm & Schedule'}</span>
              <span className="text-[#FEE500] font-mono">${selectedService?.price ?? 0}</span>
            </button>
          </div>

        </form>
      </div>
    </div>
  );
};
