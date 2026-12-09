import Link from 'next/link';
import { ShieldCheck, ArrowRight, Lock } from 'lucide-react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

export default function CheckoutUnavailablePage() {
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center px-4 py-12">
      <Card className="max-w-md w-full bg-slate-900/80 border-slate-800 text-slate-100 shadow-xl">
        <CardHeader className="text-center space-y-2">
          <div className="w-12 h-12 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center mx-auto mb-2">
            <Lock className="w-6 h-6 text-blue-400" />
          </div>
          <CardTitle className="text-xl text-white">Authenticated Billing Required</CardTitle>
          <CardDescription className="text-slate-400 text-sm">
            The standalone test checkout route is disabled. All subscription purchases and renewals are processed securely through your authenticated Billing Dashboard.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Link href="/dashboard/billing" className="block">
            <Button className="w-full bg-blue-600 hover:bg-blue-500 text-white">
              Go to Billing Dashboard
              <ArrowRight className="w-4 h-4 ml-2" />
            </Button>
          </Link>
          <Link href="/pricing" className="block">
            <Button variant="outline" className="w-full border-slate-700 text-slate-200 hover:bg-slate-800">
              View Pricing Plans
            </Button>
          </Link>
          <div className="pt-2 flex items-center justify-center gap-1.5 text-xs text-slate-400">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <span>Protected by server-verified Razorpay checkout</span>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
