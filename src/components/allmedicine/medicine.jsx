"use client";
import React, { useState, useEffect, useMemo, Suspense } from 'react';
import ProductsLoaderSkeleton from '../skeleton';
import {GiMedicinePills  } from "react-icons/gi";
import { Chip, InputAdornment, MenuItem, TextField } from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';

const DAY_IN_MS = 24 * 60 * 60 * 1000;
const EXPIRING_SOON_DAYS = 30;

// Returns "expired", "expiring" (within 30 days) or "ok" for a medicine's expiry date
const getExpiryStatus = (expirationDate, now) => {
  const expiry = new Date(expirationDate).getTime();
  if (Number.isNaN(expiry)) return { status: "ok" };
  if (expiry < now) return { status: "expired", label: "Expired" };
  const daysLeft = Math.ceil((expiry - now) / DAY_IN_MS);
  if (daysLeft <= EXPIRING_SOON_DAYS) {
    return { status: "expiring", label: daysLeft <= 1 ? "Expires in 1 day" : `Expires in ${daysLeft} days` };
  }
  return { status: "ok" };
};

const cardStyles = {
  expired: 'border-red-500 bg-red-50',
  expiring: 'border-amber-500 bg-amber-50',
  ok: 'border-gray-200',
};

const expiryTextStyles = {
  expired: 'font-semibold text-red-600',
  expiring: 'font-semibold text-amber-600',
  ok: 'font-normal',
};

const AllMedicine = () => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [sortBy, setSortBy] = useState("expiry");
  const [now] = useState(() => Date.now());

  useEffect(() => {
    const fetchData = async () => {
      try {
        const response = await fetch("/api");
        if (!response.ok) {
          throw new Error("Network response was not ok, check your internet connections");
        }
        const result = await response.json();
        setData(result.allmedicines);
      } catch (error) {
        setError(error.message);
      } finally {
        setLoading(false);
      }
    }
    fetchData();
  }, []);

  const visibleMedicines = useMemo(() => {
    if (!data) return [];
    const query = searchTerm.trim().toLowerCase();
    const filtered = query
      ? data.filter((medicine) => (medicine.name || "").toLowerCase().includes(query))
      : [...data];

    const byName = (a, b) => (a.name || "").localeCompare(b.name || "", undefined, { sensitivity: "base" });
    if (sortBy === "name") {
      filtered.sort(byName);
    } else {
      // Soonest expiry first; medicines without a valid date go last
      const time = (medicine) => {
        const value = new Date(medicine.expirationDate).getTime();
        return Number.isNaN(value) ? Infinity : value;
      };
      filtered.sort((a, b) => {
        const ta = time(a);
        const tb = time(b);
        if (ta === tb) return byName(a, b);
        return ta < tb ? -1 : 1;
      });
    }
    return filtered;
  }, [data, searchTerm, sortBy]);

  if (loading) {
    return <div><ProductsLoaderSkeleton /></div>;
  }

  if (error) {
    return <div>Error: {error}</div>;
  }

  if (!data || data.length===0) {
    return(
      <div>
        <div className='mx-8'>
  <h2 className='font-semibold font-mono text-xl'>About Expired Drugs</h2>
</div>
      <div className='flex flex-col items-center justify-center min-h-screen'>
        <GiMedicinePills className="w-32 h-32 text-gray-500" />
        <p className="mt-4 text-lg text-gray-500">No data available</p>
      </div>
      </div>

    );
  }

  const handleDateFormat = (isoString) => {
    const date = new Date(isoString);
    const day = String(date.getDate()).padStart(2, '0'); // Add leading zero if needed
    const month = String(date.getMonth() + 1).padStart(2, '0'); // Months are zero-based, so add 1
    const year = date.getFullYear();
    return `${month}-${day}-${year}`;
  }

  return (
    <div className='min-h-screen mt-20 flex flex-col px-5 lg:px-8'>
      <div>
        <h2 className='font-semibold font-mono text-xl'>All Medicines Present</h2>
      </div>
      <div className='flex flex-col sm:flex-row gap-4 mt-5'>
        <TextField
          size="small"
          label="Search medicines"
          placeholder="Search by name"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className='w-full sm:w-80'
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <SearchIcon fontSize="small" />
              </InputAdornment>
            ),
          }}
        />
        <TextField
          select
          size="small"
          label="Sort by"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value)}
          className='w-full sm:w-60'
        >
          <MenuItem value="expiry">Expiry date (soonest first)</MenuItem>
          <MenuItem value="name">Name (A–Z)</MenuItem>
        </TextField>
      </div>
      <Suspense fallback={<ProductsLoaderSkeleton/>}>
      {visibleMedicines.length === 0 ? (
        <div className='flex flex-col items-center justify-center mt-20'>
          <GiMedicinePills className="w-24 h-24 text-gray-500" />
          <p className="mt-4 text-lg text-gray-500">No medicines match &quot;{searchTerm.trim()}&quot;</p>
        </div>
      ) : (
      <div className='flex items-center justify-center'>
        <div className='grid grid-cols-1 sm:grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-4 md:gap-8 lg:gap-4 justify-center items-center mt-7'>
          {visibleMedicines.map((medicine, index) => {
            const { status, label } = getExpiryStatus(medicine.expirationDate, now);
            return (
            <div key={medicine._id || medicine.id || index} className={`relative border-2 ${cardStyles[status]} rounded-lg w-72 sm:w-72 lg:w-56 md:w-72 xlg:w-56 h-80 shadow-sm transition duration-500 ease-in-out hover:scale-105`}>
              {label && (
                <Chip
                  label={label}
                  size="small"
                  color={status === "expired" ? "error" : "warning"}
                  className='!absolute top-2 right-2'
                />
              )}
              <div>
                {medicine.imageUrl ? (
                  <img src={medicine.imageUrl} alt={medicine.name} className='w-32 h-32 rounded-sm flex items-center justify-center mx-auto pt-10' />
                ) : (
                  <GiMedicinePills  className='w-20 h-20 rounded-full flex items-center justify-center mx-auto pt-10'/>
                )}
                <div className='mt-8 pb-2'>
                  <h6 className='font-semibold text-xs text-center'>{medicine.name}</h6>
                  <h6 className='font-semibold text-xs text-center'>It is a {medicine.group} kind of drug</h6>
                  <h6 className='font-semibold text-xs text-center'>Quantity in Stock: {medicine.quantityInStock}</h6>
                  <h6 className='font-semibold text-xs text-center'>Shelf Number: {medicine.shelfNumber}</h6>
                  <h6 className='font-normal text-xs text-center'>{medicine.description}</h6>
                  <h6 className={`${expiryTextStyles[status]} text-xs text-center`}>Expiring Date: {handleDateFormat(medicine.expirationDate)}</h6>
                  <h6 className='font-normal text-xs text-center'>Manufacturing Date: {handleDateFormat(medicine.manufacturingDate)}</h6>
                  <h6 className='font-normal text-xs text-center'>Barcode Number: {medicine.barcodeEAN_13}</h6>
                </div>
              </div>
            </div>
            );
          })}
        </div>
      </div>
      )}

      </Suspense>

    </div>
  );
}

export default AllMedicine;
